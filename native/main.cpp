// ReadBookModern — 纯 Win32 + WebView2 的轻量套壳
//
// 设计要点
//   * 不依赖 Electron / Node：只有一个 exe + 系统自带的 WebView2 Runtime。
//   * 前端资源全部以 RCDATA 编进 exe，首次运行解包到
//     %LOCALAPPDATA%\ReadBookModern\app（按 build 标记判断是否需要重解）。
//   * 页面通过 SetVirtualHostNameToFolderMapping 映射到 https://readbook.local/ ——
//     给页面一个真正的 https 源，localStorage（书架/位置/书签/统计）才能持久化；
//     直接 file:// 打开时部分浏览器会禁用或隔离 localStorage。
//   * WebView2 的用户数据目录固定为 %LOCALAPPDATA%\ReadBookModern\profile，
//     所以"记录"存在本机、跨次启动保留，卸载时删这个目录即可。
//   * 外部链接交给默认浏览器；页面里的 <input type=file>、拖放、打印、全屏都可用。

#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <wrl.h>
#include <string>
#include <vector>
#include "WebView2.h"
#include "WebView2EnvironmentOptions.h"
#include "WebView2.h"

#pragma comment(lib, "user32.lib")
#pragma comment(lib, "gdi32.lib")
#pragma comment(lib, "shell32.lib")
#pragma comment(lib, "shlwapi.lib")
#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "advapi32.lib")

using Microsoft::WRL::Callback;
using Microsoft::WRL::ComPtr;

namespace {

const wchar_t* kWindowClass = L"ReadBookModernWindow";
const wchar_t* kWindowTitle = L"ReadBook 现代版";
const wchar_t* kVirtualHost = L"readbook.local";

ComPtr<ICoreWebView2Controller> g_controller;
ComPtr<ICoreWebView2> g_webview;
HWND g_hwnd = nullptr;
std::wstring g_appDir;
std::wstring g_profileDir;
std::wstring g_iniPath;
bool g_devtools = false;
bool g_useVirtualHost = true;   // 能否把页面目录映射成 https://readbook.local
std::wstring g_browserArgs;     // 透传给 WebView2 浏览器进程的参数（调试用）

// ---------------------------------------------------------------- 路径与文件

std::wstring ExeDir() {
  wchar_t buf[MAX_PATH] = {0};
  GetModuleFileNameW(nullptr, buf, MAX_PATH);
  PathRemoveFileSpecW(buf);
  return std::wstring(buf);
}

std::wstring LocalAppDataDir() {
  PWSTR p = nullptr;
  std::wstring out;
  if (SUCCEEDED(SHGetKnownFolderPath(FOLDERID_LocalAppData, 0, nullptr, &p))) {
    out = p;
    CoTaskMemFree(p);
  } else {
    out = ExeDir();
  }
  return out + L"\\ReadBookModern";
}

bool EnsureDir(const std::wstring& path) {
  if (CreateDirectoryW(path.c_str(), nullptr)) return true;
  DWORD e = GetLastError();
  if (e == ERROR_ALREADY_EXISTS) return true;
  if (e == ERROR_PATH_NOT_FOUND) {
    std::wstring parent = path;
    size_t pos = parent.find_last_of(L"\\/");
    if (pos == std::wstring::npos) return false;
    parent = parent.substr(0, pos);
    if (!EnsureDir(parent)) return false;
    return CreateDirectoryW(path.c_str(), nullptr) != 0 || GetLastError() == ERROR_ALREADY_EXISTS;
  }
  return false;
}

void RemoveTree(const std::wstring& path) {
  WIN32_FIND_DATAW fd;
  std::wstring pattern = path + L"\\*";
  HANDLE h = FindFirstFileW(pattern.c_str(), &fd);
  if (h != INVALID_HANDLE_VALUE) {
    do {
      if (!wcscmp(fd.cFileName, L".") || !wcscmp(fd.cFileName, L"..")) continue;
      std::wstring child = path + L"\\" + fd.cFileName;
      if (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
        RemoveTree(child);
      } else {
        SetFileAttributesW(child.c_str(), FILE_ATTRIBUTE_NORMAL);
        DeleteFileW(child.c_str());
      }
    } while (FindNextFileW(h, &fd));
    FindClose(h);
  }
  RemoveDirectoryW(path.c_str());
}

bool WriteFileBytes(const std::wstring& path, const void* data, DWORD size) {
  std::wstring dir = path;
  size_t pos = dir.find_last_of(L"\\/");
  if (pos != std::wstring::npos && !EnsureDir(dir.substr(0, pos))) return false;
  HANDLE h = CreateFileW(path.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS,
                         FILE_ATTRIBUTE_NORMAL, nullptr);
  if (h == INVALID_HANDLE_VALUE) return false;
  DWORD written = 0;
  BOOL ok = WriteFile(h, data, size, &written, nullptr);
  CloseHandle(h);
  return ok && written == size;
}

// 读 exe 里的 RCDATA 资源；返回 nullptr 表示不存在
const void* LoadResourceData(HINSTANCE inst, WORD id, DWORD* size) {
  HRSRC hr = FindResourceW(inst, MAKEINTRESOURCEW(id), RT_RCDATA);
  if (!hr) return nullptr;
  HGLOBAL hg = LoadResource(inst, hr);
  if (!hg) return nullptr;
  *size = SizeofResource(inst, hr);
  return LockResource(hg);
}

std::string ResourceText(HINSTANCE inst, WORD id) {
  DWORD size = 0;
  const void* p = LoadResourceData(inst, id, &size);
  if (!p) return std::string();
  return std::string(static_cast<const char*>(p), size);
}

/**
 * 把内嵌的前端资源解包到 appDir。
 * 资源约定（由 build.ps1 生成）：
 *   ID_BUILDMARK → 一行构建标记
 *   ID_FILELIST  → 每行 "资源ID<TAB>相对路径"
 */
bool ExtractApp(HINSTANCE inst, const std::wstring& appDir) {
  std::string build = ResourceText(inst, 2);   // ID_BUILDMARK
  std::wstring markPath = appDir + L"\\build.txt";

  char existing[256] = {0};
  HANDLE h = CreateFileW(markPath.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr,
                         OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
  bool same = false;
  if (h != INVALID_HANDLE_VALUE) {
    DWORD rd = 0;
    ReadFile(h, existing, sizeof(existing) - 1, &rd, nullptr);
    CloseHandle(h);
    same = build == std::string(existing, strnlen(existing, sizeof(existing) - 1));
  }
  if (same) return true;

  RemoveTree(appDir);
  if (!EnsureDir(appDir)) return false;

  std::string list = ResourceText(inst, 1);    // ID_FILELIST
  size_t pos = 0;
  while (pos < list.size()) {
    size_t eol = list.find('\n', pos);
    if (eol == std::string::npos) eol = list.size();
    std::string line = list.substr(pos, eol - pos);
    pos = eol + 1;
    while (!line.empty() && (line.back() == '\r' || line.back() == ' ')) line.pop_back();
    if (line.empty()) continue;
    size_t tab = line.find('\t');
    if (tab == std::string::npos) continue;
    WORD id = static_cast<WORD>(atoi(line.substr(0, tab).c_str()));
    std::string rel = line.substr(tab + 1);

    DWORD size = 0;
    const void* data = LoadResourceData(inst, id, &size);
    if (!data) continue;

    std::wstring relW;
    for (char c : rel) relW.push_back(c == '/' ? L'\\' : static_cast<wchar_t>(static_cast<unsigned char>(c)));
    std::wstring full = appDir + L"\\" + relW;
    WriteFileBytes(full, data, size);
  }

  WriteFileBytes(markPath, build.data(), static_cast<DWORD>(build.size()));
  return true;
}

// ---------------------------------------------------------------- 窗口尺寸记忆

RECT LoadWindowRect() {
  RECT r;
  r.left = GetPrivateProfileIntW(L"Window", L"Left", 0, g_iniPath.c_str());
  r.top = GetPrivateProfileIntW(L"Window", L"Top", 0, g_iniPath.c_str());
  r.right = GetPrivateProfileIntW(L"Window", L"Right", 0, g_iniPath.c_str());
  r.bottom = GetPrivateProfileIntW(L"Window", L"Bottom", 0, g_iniPath.c_str());
  if (r.right - r.left < 480 || r.bottom - r.top < 360) {
    // 默认：屏幕居中 1280×880
    int w = 1280, h = 880;
    int sw = GetSystemMetrics(SM_CXSCREEN), sh = GetSystemMetrics(SM_CYSCREEN);
    if (w > sw - 80) w = sw - 80;
    if (h > sh - 120) h = sh - 120;
    r.left = (sw - w) / 2;
    r.top = (sh - h) / 2;
    r.right = r.left + w;
    r.bottom = r.top + h;
  }
  return r;
}

void SaveWindowRect(HWND hwnd) {
  WINDOWPLACEMENT wp;
  wp.length = sizeof(wp);
  if (!GetWindowPlacement(hwnd, &wp)) return;
  RECT r = wp.rcNormalPosition;
  wchar_t buf[32];
  swprintf_s(buf, L"%ld", r.left);   WritePrivateProfileStringW(L"Window", L"Left", buf, g_iniPath.c_str());
  swprintf_s(buf, L"%ld", r.top);    WritePrivateProfileStringW(L"Window", L"Top", buf, g_iniPath.c_str());
  swprintf_s(buf, L"%ld", r.right);  WritePrivateProfileStringW(L"Window", L"Right", buf, g_iniPath.c_str());
  swprintf_s(buf, L"%ld", r.bottom); WritePrivateProfileStringW(L"Window", L"Bottom", buf, g_iniPath.c_str());
}

// ---------------------------------------------------------------- WebView2

void OnResize() {
  if (!g_controller || !g_hwnd) return;
  RECT rc;
  GetClientRect(g_hwnd, &rc);
  g_controller->put_Bounds(rc);
}

void NavigateApp() {
  if (!g_webview) return;
  std::wstring url = g_useVirtualHost
      ? (std::wstring(L"https://") + kVirtualHost + L"/index.html")
      : (std::wstring(L"file:///") + g_appDir + L"/index.html");
  g_webview->Navigate(url.c_str());
}

bool StartsWith(const std::wstring& s, const wchar_t* prefix) {
  size_t n = wcslen(prefix);
  return s.size() >= n && !_wcsnicmp(s.c_str(), prefix, n);
}

HRESULT InitWebView(HWND hwnd) {
  std::wstring origin = std::wstring(L"https://") + kVirtualHost + L"/";

  auto onEnv = Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>(
      [hwnd, origin](HRESULT result, ICoreWebView2Environment* env) -> HRESULT {
        if (FAILED(result) || !env) {
          std::wstring msg = L"无法创建 WebView2 环境（HRESULT=0x";
          wchar_t hex[16];
          swprintf_s(hex, L"%08X", static_cast<unsigned>(result));
          msg += hex;
          msg += L"）。\n\n请确认系统已安装 WebView2 Runtime：\n"
                 L"https://developer.microsoft.com/microsoft-edge/webview2/";
          MessageBoxW(hwnd, msg.c_str(), kWindowTitle, MB_ICONERROR | MB_OK);
          PostMessageW(hwnd, WM_CLOSE, 0, 0);
          return result;
        }

        return env->CreateCoreWebView2Controller(
            hwnd,
            Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(
                [hwnd, env, origin](HRESULT hr2, ICoreWebView2Controller* controller) -> HRESULT {
                  if (FAILED(hr2) || !controller) {
                    MessageBoxW(hwnd, L"无法创建 WebView2 控制器。", kWindowTitle, MB_ICONERROR | MB_OK);
                    PostMessageW(hwnd, WM_CLOSE, 0, 0);
                    return hr2;
                  }
                  g_controller = controller;
                  g_controller->AddRef();
                  OnResize();

                  g_controller->get_CoreWebView2(g_webview.GetAddressOf());
                  if (!g_webview) return E_FAIL;

                  // 页面来自 exe 内的资源文件夹。映射成一个 https 源，页面才有正常的
                  // localStorage / 剪贴板 / fetch（file:// 源在部分浏览器里是被隔离的）。
                  // SetVirtualHostNameToFolderMapping 在 ICoreWebView2_3 上，需要 QueryInterface；
                  // 老运行时没有这个接口时退回 file:// 打开。
                  ComPtr<ICoreWebView2_3> webview3;
                  bool mapped = false;
                  if (SUCCEEDED(g_webview->QueryInterface(IID_PPV_ARGS(webview3.GetAddressOf()))) && webview3) {
                    mapped = SUCCEEDED(webview3->SetVirtualHostNameToFolderMapping(
                        kVirtualHost, g_appDir.c_str(), COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_ALLOW));
                  }

                  ComPtr<ICoreWebView2Settings> settings;
                  if (SUCCEEDED(g_webview->get_Settings(settings.GetAddressOf())) && settings) {
                    settings->put_IsStatusBarEnabled(FALSE);
                    settings->put_AreDefaultContextMenusEnabled(TRUE);   // 保留"复制/全选"
                    settings->put_AreDevToolsEnabled(g_devtools ? TRUE : FALSE);
                    settings->put_IsZoomControlEnabled(TRUE);
                    ComPtr<ICoreWebView2Settings3> settings3;
                    if (SUCCEEDED(settings.As(&settings3)) && settings3) {
                      settings3->put_AreBrowserAcceleratorKeysEnabled(TRUE);   // Ctrl+F / Ctrl+P 等
                    }
                  }
                  g_useVirtualHost = mapped;

                  // 外部链接交给默认浏览器，页面内部导航放行
                  EventRegistrationToken tok;
                  g_webview->add_NewWindowRequested(
                      Callback<ICoreWebView2NewWindowRequestedEventHandler>(
                          [](ICoreWebView2*, ICoreWebView2NewWindowRequestedEventArgs* args) -> HRESULT {
                            /* 新窗口一律交给系统默认浏览器 */
                            LPWSTR uri = nullptr;
                            args->get_Uri(&uri);
                            if (uri) {
                              ShellExecuteW(nullptr, L"open", uri, nullptr, nullptr, SW_SHOWNORMAL);
                              CoTaskMemFree(uri);
                            }
                            args->put_Handled(TRUE);
                            return S_OK;
                          }).Get(), &tok);

                  g_webview->add_NavigationStarting(
                      Callback<ICoreWebView2NavigationStartingEventHandler>(
                          [](ICoreWebView2*, ICoreWebView2NavigationStartingEventArgs* args) -> HRESULT {
                            LPWSTR uri = nullptr;
                            args->get_Uri(&uri);
                            std::wstring u = uri ? uri : L"";
                            if (uri) CoTaskMemFree(uri);
                            // 只允许留在自己的页面目录里，其它一律交给默认浏览器
                            std::wstring allow = g_useVirtualHost
                                ? (std::wstring(L"https://") + kVirtualHost + L"/")
                                : (std::wstring(L"file:///") + g_appDir);
                            if (!StartsWith(u, allow.c_str())) {
                              args->put_Cancel(TRUE);
                              if (StartsWith(u, L"http")) {
                                ShellExecuteW(nullptr, L"open", u.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
                              }
                            }
                            return S_OK;
                          }).Get(), &tok);

                  // "打开剪贴板" 功能需要读剪贴板权限
                  g_webview->add_PermissionRequested(
                      Callback<ICoreWebView2PermissionRequestedEventHandler>(
                          [](ICoreWebView2*, ICoreWebView2PermissionRequestedEventArgs* args) -> HRESULT {
                            COREWEBVIEW2_PERMISSION_KIND kind = COREWEBVIEW2_PERMISSION_KIND_UNKNOWN_PERMISSION;
                            args->get_PermissionKind(&kind);
                            if (kind == COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ) {
                              args->put_State(COREWEBVIEW2_PERMISSION_STATE_ALLOW);
                            }
                            return S_OK;
                          }).Get(), &tok);

                  NavigateApp();
                  return S_OK;
                }).Get());
      });

  // 调试参数（--remote-debugging-port 等）要透传给 WebView2 浏览器进程
  ComPtr<CoreWebView2EnvironmentOptions> options;
  if (!g_browserArgs.empty()) {
    options = Microsoft::WRL::Make<CoreWebView2EnvironmentOptions>();
    if (options) options->put_AdditionalBrowserArguments(g_browserArgs.c_str());
  }
  return CreateCoreWebView2EnvironmentWithOptions(nullptr, g_profileDir.c_str(), options.Get(), onEnv.Get());
}

// ---------------------------------------------------------------- 窗口过程

LRESULT CALLBACK WndProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
  switch (msg) {
    case WM_SIZE:
      OnResize();
      return 0;
    case WM_SETFOCUS:
      if (g_controller) g_controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
      return 0;
    case WM_DESTROY:
      SaveWindowRect(hwnd);
      PostQuitMessage(0);
      return 0;
    case WM_CLOSE:
      if (g_controller) g_controller->Close();
      DestroyWindow(hwnd);
      return 0;
    default:
      return DefWindowProcW(hwnd, msg, wp, lp);
  }
}

}  // namespace

int APIENTRY wWinMain(HINSTANCE inst, HINSTANCE, LPWSTR cmdLine, int) {
  CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
  SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);

  // 命令行参数：
  //   --devtools                     允许打开开发者工具（默认关闭）
  //   --remote-debugging-port=NNNN   透传给 WebView2 浏览器进程，便于自动化验收
  if (cmdLine) {
    std::wstring args = cmdLine;
    if (args.find(L"--devtools") != std::wstring::npos) g_devtools = true;
    const std::wstring key = L"--remote-debugging-port=";
    size_t p = args.find(key);
    if (p != std::wstring::npos) {
      size_t start = p + key.size();
      size_t end = args.find(L' ', start);
      std::wstring port = args.substr(start, end == std::wstring::npos ? std::wstring::npos : end - start);
      if (!port.empty()) g_browserArgs = key + port;
    }
  }

  std::wstring root = LocalAppDataDir();
  g_appDir = root + L"\\app";
  g_profileDir = root + L"\\profile";
  g_iniPath = root + L"\\window.ini";
  EnsureDir(root);
  EnsureDir(g_profileDir);

  if (!ExtractApp(inst, g_appDir)) {
    MessageBoxW(nullptr, L"解包前端资源失败，请检查 %LOCALAPPDATA% 目录权限。", kWindowTitle, MB_ICONERROR);
    return 1;
  }

  WNDCLASSEXW wc = {sizeof(wc)};
  wc.lpfnWndProc = WndProc;
  wc.hInstance = inst;
  wc.hCursor = LoadCursor(nullptr, IDC_ARROW);
  wc.hbrBackground = reinterpret_cast<HBRUSH>(COLOR_WINDOW + 1);
  wc.lpszClassName = kWindowClass;
  wc.hIcon = LoadIcon(nullptr, IDI_APPLICATION);
  wc.hIconSm = wc.hIcon;
  RegisterClassExW(&wc);

  RECT rc = LoadWindowRect();
  std::wstring title = kWindowTitle;
  g_hwnd = CreateWindowExW(0, kWindowClass, title.c_str(), WS_OVERLAPPEDWINDOW,
                           rc.left, rc.top, rc.right - rc.left, rc.bottom - rc.top,
                           nullptr, nullptr, inst, nullptr);
  if (!g_hwnd) return 1;

  ShowWindow(g_hwnd, SW_SHOW);
  UpdateWindow(g_hwnd);

  if (FAILED(InitWebView(g_hwnd))) {
    MessageBoxW(g_hwnd, L"初始化 WebView2 失败。", kWindowTitle, MB_ICONERROR);
    return 1;
  }

  MSG msg;
  while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
    TranslateMessage(&msg);
    DispatchMessageW(&msg);
  }

  g_webview.Reset();
  g_controller.Reset();
  CoUninitialize();
  return 0;
}
