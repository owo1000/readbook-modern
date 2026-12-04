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
#include <commdlg.h>
#include <cctype>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cwchar>
#include <cwctype>
#include <string>
#include <vector>

#ifdef RB_USE_WEBVIEW2_LOADER_DLL
// Linux/MinGW 交叉编译：动态加载 WebView2Loader.dll，并用轻量 WRL 兼容层。
#include <wrl.h>
#include "wrl_compat.h"
#else
// Windows/MSVC 构建：使用官方 WRL 与 WebView2LoaderStatic.lib。
#include <wrl.h>
#include "WebView2EnvironmentOptions.h"
#endif
#include "WebView2.h"

#ifdef _MSC_VER
#pragma comment(lib, "user32.lib")
#pragma comment(lib, "gdi32.lib")
#pragma comment(lib, "shell32.lib")
#pragma comment(lib, "shlwapi.lib")
#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "advapi32.lib")
#pragma comment(lib, "comdlg32.lib")   // ChooseFontW
#endif

// MinGW-w64 11 的头文件还没有这个 Win10 常量 / API，运行时动态解析。
#ifndef DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2
#define DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 ((DPI_AWARENESS_CONTEXT)-4)
#endif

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

// ---------------------------------------------------------------- Web ↔ 原生消息
// 页面用 chrome.webview.postMessage 请求打开 ChooseFontW，宿主用
// PostWebMessageAsJson 把结果送回。JSON 解析只取本项目自己发出的几个键，
// 不引入第三方 JSON 库，保持单文件、零外部依赖。

std::wstring Utf8ToWide(const std::string& s) {
  if (s.empty()) return L"";
  int n = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), static_cast<int>(s.size()), nullptr, 0);
  std::wstring out(static_cast<size_t>(n), L'\0');
  if (n > 0) MultiByteToWideChar(CP_UTF8, 0, s.c_str(), static_cast<int>(s.size()), &out[0], n);
  return out;
}

std::string WideToUtf8(const std::wstring& s) {
  if (s.empty()) return std::string();
  int n = WideCharToMultiByte(CP_UTF8, 0, s.c_str(), static_cast<int>(s.size()), nullptr, 0, nullptr, nullptr);
  std::string out(static_cast<size_t>(n), '\0');
  if (n > 0) WideCharToMultiByte(CP_UTF8, 0, s.c_str(), static_cast<int>(s.size()), &out[0], n, nullptr, nullptr);
  return out;
}

std::string JsonEscape(const std::string& s) {
  std::string out;
  for (unsigned char c : s) {
    switch (c) {
      case '"': out += "\\\""; break;
      case '\\': out += "\\\\"; break;
      case '\n': out += "\\n"; break;
      case '\r': out += "\\r"; break;
      case '\t': out += "\\t"; break;
      default:
        if (c < 0x20) {
          char buf[8];
          snprintf(buf, sizeof(buf), "\\u%04X", c);
          out += buf;
        } else {
          out.push_back(static_cast<char>(c));
        }
    }
  }
  return out;
}

size_t JsonValueStart(const std::string& json, const char* key) {
  std::string needle = std::string("\"") + key + "\"";
  size_t p = json.find(needle);
  if (p == std::string::npos) return std::string::npos;
  p = json.find(':', p + needle.size());
  if (p == std::string::npos) return std::string::npos;
  ++p;
  while (p < json.size() && std::isspace(static_cast<unsigned char>(json[p]))) ++p;
  return p;
}

std::string JsonString(const std::string& json, const char* key, const std::string& fallback = std::string()) {
  size_t p = JsonValueStart(json, key);
  if (p == std::string::npos || p >= json.size() || json[p] != '"') return fallback;
  ++p;
  std::string out;
  while (p < json.size()) {
    char c = json[p++];
    if (c == '"') break;
    if (c != '\\') { out.push_back(c); continue; }
    if (p >= json.size()) break;
    char e = json[p++];
    switch (e) {
      case '"': out.push_back('"'); break;
      case '\\': out.push_back('\\'); break;
      case '/': out.push_back('/'); break;
      case 'n': out.push_back('\n'); break;
      case 'r': out.push_back('\r'); break;
      case 't': out.push_back('\t'); break;
      case 'b': out.push_back('\b'); break;
      case 'f': out.push_back('\f'); break;
      case 'u': {
        if (p + 4 <= json.size()) {
          unsigned cp = 0;
          for (int i = 0; i < 4; ++i) {
            char h = json[p + i];
            cp <<= 4;
            if (h >= '0' && h <= '9') cp += static_cast<unsigned>(h - '0');
            else if (h >= 'a' && h <= 'f') cp += static_cast<unsigned>(h - 'a' + 10);
            else if (h >= 'A' && h <= 'F') cp += static_cast<unsigned>(h - 'A' + 10);
          }
          p += 4;
          if (cp < 0x80) out.push_back(static_cast<char>(cp));
          else if (cp < 0x800) {
            out.push_back(static_cast<char>(0xC0 | (cp >> 6)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
          } else {
            out.push_back(static_cast<char>(0xE0 | (cp >> 12)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
          }
        }
        break;
      }
      default: out.push_back(e); break;
    }
  }
  return out;
}

double JsonNumber(const std::string& json, const char* key, double fallback) {
  size_t p = JsonValueStart(json, key);
  if (p == std::string::npos || p >= json.size()) return fallback;
  char* end = nullptr;
  double v = std::strtod(json.c_str() + p, &end);
  return end && end != json.c_str() + p ? v : fallback;
}

bool JsonBool(const std::string& json, const char* key, bool fallback) {
  size_t p = JsonValueStart(json, key);
  if (p == std::string::npos) return fallback;
  if (json.compare(p, 4, "true") == 0) return true;
  if (json.compare(p, 5, "false") == 0) return false;
  return fallback;
}

int ScreenDpiY() {
  HDC dc = GetDC(nullptr);
  int dpi = dc ? GetDeviceCaps(dc, LOGPIXELSY) : 96;
  if (dc) ReleaseDC(nullptr, dc);
  return dpi > 0 ? dpi : 96;
}

/** 把 ChooseFontW 的结果（或取消）回传给页面。 */
void ReplyFont(ICoreWebView2* webview, const std::string& id, bool ok,
               const LOGFONTW& lf, int pointTenths) {
  if (!webview) return;
  int dpi = ScreenDpiY();
  double point = pointTenths > 0
      ? pointTenths / 10.0
      : (lf.lfHeight < 0 ? -static_cast<double>(lf.lfHeight) * 72.0 / dpi : 12.0);
  double px = point * dpi / 72.0;

  std::string json = "{\"__rbNativeResult\":1,\"ok\":";
  json += ok ? "true" : "false";
  json += ",\"id\":\"" + JsonEscape(id) + "\"";
  json += ",\"face\":\"" + JsonEscape(WideToUtf8(lf.lfFaceName)) + "\"";
  json += ",\"point\":" + std::to_string(point);
  json += ",\"sizePx\":" + std::to_string(std::lround(px));
  // C++ 里两个 const char* 不能用 + 拼接，必须逐段 append。
  json += ",\"bold\":";
  json += (lf.lfWeight >= FW_BOLD ? "true" : "false");
  json += ",\"italic\":";
  json += (lf.lfItalic ? "true" : "false");
  json += "}";
  webview->PostWebMessageAsJson(Utf8ToWide(json).c_str());
}

void ShowFontDialog(ICoreWebView2* webview, const std::string& json) {
  std::string id = JsonString(json, "id");
  if (id.empty()) return;

  int dpi = ScreenDpiY();
  double point = JsonNumber(json, "point", 12);
  if (point <= 0 || point > 1638) point = 12;

  LOGFONTW lf = {};
  lf.lfHeight = -static_cast<LONG>(std::lround(point * dpi / 72.0));
  lf.lfWeight = JsonBool(json, "bold", false) ? FW_BOLD : FW_NORMAL;
  lf.lfItalic = JsonBool(json, "italic", false) ? TRUE : FALSE;
  lf.lfCharSet = DEFAULT_CHARSET;
  std::wstring face = Utf8ToWide(JsonString(json, "face"));
  wcsncpy(lf.lfFaceName, face.c_str(), LF_FACESIZE - 1);
  lf.lfFaceName[LF_FACESIZE - 1] = L'\0';

  CHOOSEFONTW cf = {};
  cf.lStructSize = sizeof(cf);
  cf.hwndOwner = g_hwnd;
  cf.lpLogFont = &lf;
  cf.Flags = CF_SCREENFONTS | CF_INITTOLOGFONTSTRUCT | CF_EFFECTS;
  // CHOOSEFONT 的成员是 rgbColors（不是 rgbFont），也没有 lpCustColors
  // （那是 CHOOSECOLOR 的成员）；iPointSize 的单位是 1/10 磅。
  cf.rgbColors = RGB(0, 0, 0);

  if (ChooseFontW(&cf)) {
    ReplyFont(webview, id, true, lf, static_cast<int>(cf.iPointSize));
  } else {
    ReplyFont(webview, id, false, lf, 0);
  }
}

// ---------------------------------------------------------------- 另存为（原生）

bool WriteFileBytes(const std::wstring& path, const void* data, DWORD size); // 定义在下方

void ReplySave(ICoreWebView2* webview, const std::string& id, bool ok,
               const std::wstring& path, const std::string& error) {
  if (!webview) return;
  std::string json = "{\"__rbNativeResult\":1,\"kind\":\"saveFile\",\"ok\":";
  json += ok ? "true" : "false";
  json += ",\"id\":\"" + JsonEscape(id) + "\"";
  json += ",\"path\":\"" + JsonEscape(WideToUtf8(path)) + "\"";
  json += ",\"error\":\"" + JsonEscape(error) + "\"}";
  webview->PostWebMessageAsJson(Utf8ToWide(json).c_str());
}

bool Base64Decode(const std::string& in, std::string& out) {
  static const char* alphabet =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  int value[256];
  std::memset(value, -1, sizeof(value));
  for (int i = 0; i < 64; ++i) value[static_cast<unsigned char>(alphabet[i])] = i;
  out.clear();
  out.reserve(in.size() * 3 / 4);
  int bits = 0, nbits = 0;
  for (size_t i = 0; i < in.size(); ++i) {
    unsigned char c = static_cast<unsigned char>(in[i]);
    if (c == '=') break;
    if (c == '\r' || c == '\n' || c == ' ' || c == '\t') continue;
    int v = value[c];
    if (v < 0) return false;
    bits = (bits << 6) | v;
    nbits += 6;
    if (nbits >= 8) {
      nbits -= 8;
      out.push_back(static_cast<char>((bits >> nbits) & 0xff));
    }
  }
  return true;
}

UINT CodePageFor(const std::string& encoding) {
  if (encoding == "gb18030" || encoding == "gbk" || encoding == "gb2312") return 54936;
  if (encoding == "big5") return 950;
  if (encoding == "utf-16le") return 1200;
  if (encoding == "utf-16be") return 1201;
  return CP_UTF8;
}

bool WriteTextEncoded(const std::wstring& path, const std::string& utf8,
                      const std::string& encoding, bool bom) {
  int wlen = MultiByteToWideChar(CP_UTF8, 0, utf8.c_str(),
                                 static_cast<int>(utf8.size()), nullptr, 0);
  std::wstring wide;
  wide.resize(wlen > 0 ? static_cast<size_t>(wlen) : 0);
  if (wlen > 0) {
    MultiByteToWideChar(CP_UTF8, 0, utf8.c_str(), static_cast<int>(utf8.size()),
                        &wide[0], wlen);
  }

  std::string bytes;
  if (bom) {
    if (encoding == "utf-8") bytes.append("\xEF\xBB\xBF", 3);
    else if (encoding == "utf-16le") bytes.append("\xFF\xFE", 2);
    else if (encoding == "utf-16be") bytes.append("\xFE\xFF", 2);
  }
  int n = WideCharToMultiByte(CodePageFor(encoding), 0, wide.c_str(),
                              static_cast<int>(wide.size()), nullptr, 0, nullptr, nullptr);
  if (n > 0) {
    std::string body(static_cast<size_t>(n), '\0');
    WideCharToMultiByte(CodePageFor(encoding), 0, wide.c_str(),
                        static_cast<int>(wide.size()), &body[0], n, nullptr, nullptr);
    bytes += body;
  }
  return WriteFileBytes(path, bytes.data(), static_cast<DWORD>(bytes.size()));
}

void ShowSaveDialog(ICoreWebView2* webview, const std::string& json) {
  std::string id = JsonString(json, "id");
  std::string encoding = JsonString(json, "encoding");
  if (encoding.empty()) encoding = "utf-8";
  bool bom = JsonBool(json, "bom", false);

  std::string utf8;
  if (!Base64Decode(JsonString(json, "data"), utf8)) {
    ReplySave(webview, id, false, L"", "正文解码失败");
    return;
  }

  wchar_t file[MAX_PATH] = {0};
  std::wstring suggested = Utf8ToWide(JsonString(json, "name"));
  if (suggested.empty()) suggested = L"readbook.txt";
  wcsncpy(file, suggested.c_str(), MAX_PATH - 1);

  OPENFILENAMEW ofn = {};
  ofn.lStructSize = sizeof(ofn);
  ofn.hwndOwner = g_hwnd;
  ofn.lpstrFilter = L"文本文件 (*.txt)\0*.txt\0所有文件 (*.*)\0*.*\0\0";
  ofn.lpstrFile = file;
  ofn.nMaxFile = MAX_PATH;
  ofn.lpstrDefExt = L"txt";
  ofn.Flags = OFN_EXPLORER | OFN_OVERWRITEPROMPT | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR;
  if (!GetSaveFileNameW(&ofn)) {
    ReplySave(webview, id, false, L"", "");   // 用户取消，不报错
    return;
  }
  if (!WriteTextEncoded(file, utf8, encoding, bom)) {
    ReplySave(webview, id, false, L"", "写入文件失败，请检查目录权限");
    return;
  }
  ReplySave(webview, id, true, file, "");
}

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

// ---------------------------------------------------------------- 配置 ini（前端设置持久化）

// 只保留安全字符，避免前端传入路径穿越
std::wstring ConfigIniPath(const std::string& name) {
  std::wstring raw = Utf8ToWide(name);
  std::wstring safe;
  for (size_t i = 0; i < raw.size(); ++i) {
    wchar_t c = raw[i];
    if (iswalnum(c) || c == L'.' || c == L'_' || c == L'-') safe += c;
  }
  if (safe.empty() || safe == L"." || safe == L"..") safe = L"config.ini";
  return LocalAppDataDir() + L"\\" + safe;
}

std::string ReadTextFileUtf8(const std::wstring& path) {
  HANDLE h = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr,
                         OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (h == INVALID_HANDLE_VALUE) return std::string();
  LARGE_INTEGER size = {};
  if (!GetFileSizeEx(h, &size) || size.QuadPart <= 0 || size.QuadPart > 8 * 1024 * 1024) {
    CloseHandle(h);
    return std::string();
  }
  std::string out(static_cast<size_t>(size.QuadPart), '\0');
  DWORD read = 0;
  BOOL ok = ReadFile(h, &out[0], static_cast<DWORD>(out.size()), &read, nullptr);
  CloseHandle(h);
  if (!ok) return std::string();
  out.resize(read);
  if (out.size() >= 3 && static_cast<unsigned char>(out[0]) == 0xEF &&
      static_cast<unsigned char>(out[1]) == 0xBB && static_cast<unsigned char>(out[2]) == 0xBF) {
    out.erase(0, 3);
  }
  return out;
}

void ReplyConfigIni(ICoreWebView2* webview, const std::string& id, const std::string& kind,
                    bool ok, const std::string& data) {
  if (!webview) return;
  std::string json = "{\"__rbNativeResult\":1,\"kind\":\"" + JsonEscape(kind) +
                     "\",\"id\":\"" + JsonEscape(id) + "\",\"ok\":";
  json += ok ? "true" : "false";
  json += ",\"data\":\"" + JsonEscape(data) + "\"}";
  webview->PostWebMessageAsJson(Utf8ToWide(json).c_str());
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

#ifdef RB_USE_WEBVIEW2_LOADER_DLL
  // 资源 ID 3 = WebView2Loader.dll，解包后动态加载，交付仍是单个 exe。
  DWORD dllSize = 0;
  const void* dll = LoadResourceData(inst, 3, &dllSize);
  if (!dll || !WriteFileBytes(appDir + L"\\WebView2Loader.dll", dll, dllSize)) return false;
#endif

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

// ---------------------------------------------------------------- WebView2Loader

typedef HRESULT (STDMETHODCALLTYPE* CreateEnvironmentFn)(
    PCWSTR, PCWSTR, ICoreWebView2EnvironmentOptions*,
    ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler*);

#ifdef RB_USE_WEBVIEW2_LOADER_DLL
static CreateEnvironmentFn g_createEnvironment = nullptr;
#else
static CreateEnvironmentFn g_createEnvironment = &CreateCoreWebView2EnvironmentWithOptions;
#endif

#ifdef RB_USE_WEBVIEW2_LOADER_DLL

/** 不依赖 WRL RuntimeClass 的最小 EnvironmentOptions 实现。 */
class BasicEnvironmentOptions : public ICoreWebView2EnvironmentOptions {
 public:
  BasicEnvironmentOptions() : refs_(0), sso_(FALSE) {}

  HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
    if (!ppv) return E_POINTER;
    if (IsEqualIID(riid, IID_IUnknown) ||
        IsEqualIID(riid, IID_ICoreWebView2EnvironmentOptions)) {
      *ppv = static_cast<ICoreWebView2EnvironmentOptions*>(this);
      AddRef();
      return S_OK;
    }
    *ppv = nullptr;
    return E_NOINTERFACE;
  }
  ULONG STDMETHODCALLTYPE AddRef() override { return ++refs_; }
  ULONG STDMETHODCALLTYPE Release() override {
    ULONG left = --refs_;
    if (!left) delete this;
    return left;
  }

  HRESULT STDMETHODCALLTYPE get_AdditionalBrowserArguments(LPWSTR* value) override {
    return CopyOut(value, args_);
  }
  HRESULT STDMETHODCALLTYPE put_AdditionalBrowserArguments(LPCWSTR value) override {
    args_ = value ? value : L"";
    return S_OK;
  }
  HRESULT STDMETHODCALLTYPE get_Language(LPWSTR* value) override {
    return CopyOut(value, language_);
  }
  HRESULT STDMETHODCALLTYPE put_Language(LPCWSTR value) override {
    language_ = value ? value : L"";
    return S_OK;
  }
  HRESULT STDMETHODCALLTYPE get_TargetCompatibleBrowserVersion(LPWSTR* value) override {
    return CopyOut(value, targetVersion_);
  }
  HRESULT STDMETHODCALLTYPE put_TargetCompatibleBrowserVersion(LPCWSTR value) override {
    targetVersion_ = value ? value : L"";
    return S_OK;
  }
  HRESULT STDMETHODCALLTYPE get_AllowSingleSignOnUsingOSPrimaryAccount(BOOL* allow) override {
    if (!allow) return E_POINTER;
    *allow = sso_;
    return S_OK;
  }
  HRESULT STDMETHODCALLTYPE put_AllowSingleSignOnUsingOSPrimaryAccount(BOOL allow) override {
    sso_ = allow;
    return S_OK;
  }

 private:
  static HRESULT CopyOut(LPWSTR* out, const std::wstring& src) {
    if (!out) return E_POINTER;
    size_t bytes = (src.size() + 1) * sizeof(wchar_t);
    wchar_t* buf = static_cast<wchar_t*>(CoTaskMemAlloc(bytes));
    if (!buf) return E_OUTOFMEMORY;
    memcpy(buf, src.c_str(), bytes);
    *out = buf;
    return S_OK;
  }

  ULONG refs_;
  BOOL sso_;
  std::wstring args_;
  std::wstring language_;
  std::wstring targetVersion_;
};

bool LoadWebView2Loader() {
  std::wstring appDll = g_appDir.empty() ? L"" : g_appDir + L"\\WebView2Loader.dll";
  std::wstring exeDll = ExeDir() + L"\\WebView2Loader.dll";
  const wchar_t* candidates[] = {
      appDll.empty() ? nullptr : appDll.c_str(),
      exeDll.c_str(),
      L"WebView2Loader.dll"  // 系统 PATH
  };
  for (const wchar_t* path : candidates) {
    if (!path) continue;
    HMODULE mod = LoadLibraryW(path);
    if (!mod) continue;
    g_createEnvironment = reinterpret_cast<CreateEnvironmentFn>(
        GetProcAddress(mod, "CreateCoreWebView2EnvironmentWithOptions"));
    if (g_createEnvironment) return true;
  }
  return false;
}

#else  // _MSC_VER

bool LoadWebView2Loader() {
  // MSVC 构建直接静态链接 WebView2LoaderStatic.lib。
  return true;
}

#endif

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
  swprintf(buf, 32, L"%ld", static_cast<long>(r.left));   WritePrivateProfileStringW(L"Window", L"Left", buf, g_iniPath.c_str());
  swprintf(buf, 32, L"%ld", static_cast<long>(r.top));    WritePrivateProfileStringW(L"Window", L"Top", buf, g_iniPath.c_str());
  swprintf(buf, 32, L"%ld", static_cast<long>(r.right));  WritePrivateProfileStringW(L"Window", L"Right", buf, g_iniPath.c_str());
  swprintf(buf, 32, L"%ld", static_cast<long>(r.bottom)); WritePrivateProfileStringW(L"Window", L"Bottom", buf, g_iniPath.c_str());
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
  if (s.size() < n) return false;
  for (size_t i = 0; i < n; ++i) {
    if (std::towlower(s[i]) != std::towlower(prefix[i])) return false;
  }
  return true;
}

HRESULT InitWebView(HWND hwnd) {
  std::wstring origin = std::wstring(L"https://") + kVirtualHost + L"/";

  auto onEnv = Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>(
      [hwnd, origin](HRESULT result, ICoreWebView2Environment* env) -> HRESULT {
        if (FAILED(result) || !env) {
          std::wstring msg = L"无法创建 WebView2 环境（HRESULT=0x";
          wchar_t hex[16];
          swprintf(hex, 16, L"%08X", static_cast<unsigned>(result));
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
                  // 不用 IID_PPV_ARGS：它依赖 __uuidof(T)，MinGW-w64 没有为 WebView2
                  // 接口生成 __mingw_uuidof 特化，会链接失败。直接用 SDK 里的 IID 常量。
                  if (SUCCEEDED(g_webview->QueryInterface(
                          IID_ICoreWebView2_3,
                          reinterpret_cast<void**>(webview3.GetAddressOf()))) && webview3) {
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
                    if (SUCCEEDED(settings->QueryInterface(
                            IID_ICoreWebView2Settings3,
                            reinterpret_cast<void**>(settings3.GetAddressOf()))) && settings3) {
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

                  // 原生字体对话框：前端 postMessage → ChooseFontW → PostWebMessageAsJson
                  g_webview->add_WebMessageReceived(
                      Callback<ICoreWebView2WebMessageReceivedEventHandler>(
                          [](ICoreWebView2* sender, ICoreWebView2WebMessageReceivedEventArgs* args) -> HRESULT {
                            LPWSTR raw = nullptr;
                            // WebView2 接口里没有 get_Json，正确名字是 get_WebMessageAsJson。
                            if (FAILED(args->get_WebMessageAsJson(&raw)) || !raw) return S_OK;
                            std::string json = WideToUtf8(raw);
                            CoTaskMemFree(raw);
                            if (json.find("\"__rbNative\"") != std::string::npos) {
                              std::string kind = JsonString(json, "kind");
                              if (kind == "chooseFont") ShowFontDialog(sender, json);
                              else if (kind == "saveFile") ShowSaveDialog(sender, json);
                              else if (kind == "readConfigIni") {
                                ReplyConfigIni(sender, JsonString(json, "id"), kind, true,
                                               ReadTextFileUtf8(ConfigIniPath(JsonString(json, "name"))));
                              } else if (kind == "writeConfigIni") {
                                std::string data;
                                bool ok = Base64Decode(JsonString(json, "data"), data) &&
                                          WriteTextEncoded(ConfigIniPath(JsonString(json, "name")),
                                                           data, "utf-8", false);
                                ReplyConfigIni(sender, JsonString(json, "id"), kind, ok, std::string());
                              }
                            }
                            return S_OK;
                          }).Get(), &tok);

                  // 在页面脚本之前打标记：前端据此判断是否可以使用原生对话框
                  g_webview->AddScriptToExecuteOnDocumentCreated(
                      L"(function(){try{if(window.chrome&&window.chrome.webview&&"
                      L"window.chrome.webview.postMessage){window.__RB_HAS_NATIVE__=true;"
                      L"window.__RB_HAS_NATIVE_FONT__=true;window.__RB_HAS_NATIVE_SAVE__=true;}}catch(e){}})();",
                      Callback<ICoreWebView2AddScriptToExecuteOnDocumentCreatedCompletedHandler>(
                          [](HRESULT, LPCWSTR) -> HRESULT { return S_OK; }).Get());

                  NavigateApp();
                  return S_OK;
                }).Get());
      });

  // 调试参数（--remote-debugging-port 等）要透传给 WebView2 浏览器进程
  ComPtr<ICoreWebView2EnvironmentOptions> options;
  if (!g_browserArgs.empty()) {
#ifdef RB_USE_WEBVIEW2_LOADER_DLL
    options = Microsoft::WRL::Make<BasicEnvironmentOptions>();
#else
    options = Microsoft::WRL::Make<CoreWebView2EnvironmentOptions>();
#endif
    if (options) options->put_AdditionalBrowserArguments(g_browserArgs.c_str());
  }
  return g_createEnvironment(nullptr, g_profileDir.c_str(), options.Get(), onEnv.Get());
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
#ifdef RB_USE_WEBVIEW2_LOADER_DLL
  {
    HMODULE u32 = GetModuleHandleW(L"user32.dll");
    typedef BOOL (WINAPI* SetDpiContextFn)(DPI_AWARENESS_CONTEXT);
    SetDpiContextFn setDpi = reinterpret_cast<SetDpiContextFn>(
        u32 ? GetProcAddress(u32, "SetProcessDpiAwarenessContext") : nullptr);
    if (setDpi) setDpi(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    else SetProcessDPIAware();
  }
#else
  SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
#endif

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
  if (!LoadWebView2Loader()) {
    MessageBoxW(nullptr, L"无法加载 WebView2Loader.dll（应随 exe 一起解包）。", kWindowTitle, MB_ICONERROR);
    return 1;
  }

  // 图标在 resources.rc 里以 「1 ICON "app.ico"」 编译进 exe。
  // 之前窗口类直接用 IDI_APPLICATION，导致标题栏/任务栏显示系统默认图标，
  // 资源里的多尺寸 ico 完全没被用到。这里按系统要求分别加载大/小图标。
  HICON hIconBig = reinterpret_cast<HICON>(LoadImageW(
      inst, MAKEINTRESOURCEW(1), IMAGE_ICON,
      GetSystemMetrics(SM_CXICON), GetSystemMetrics(SM_CYICON), LR_DEFAULTCOLOR));
  HICON hIconSmall = reinterpret_cast<HICON>(LoadImageW(
      inst, MAKEINTRESOURCEW(1), IMAGE_ICON,
      GetSystemMetrics(SM_CXSMICON), GetSystemMetrics(SM_CYSMICON), LR_DEFAULTCOLOR));
  if (!hIconBig) hIconBig = LoadIcon(nullptr, IDI_APPLICATION);
  if (!hIconSmall) hIconSmall = hIconBig;

  WNDCLASSEXW wc = {sizeof(wc)};
  wc.lpfnWndProc = WndProc;
  wc.hInstance = inst;
  wc.hCursor = LoadCursor(nullptr, IDC_ARROW);
  wc.hbrBackground = reinterpret_cast<HBRUSH>(COLOR_WINDOW + 1);
  wc.lpszClassName = kWindowClass;
  wc.hIcon = hIconBig;
  wc.hIconSm = hIconSmall;
  RegisterClassExW(&wc);

  RECT rc = LoadWindowRect();
  std::wstring title = kWindowTitle;
  g_hwnd = CreateWindowExW(0, kWindowClass, title.c_str(), WS_OVERLAPPEDWINDOW,
                           rc.left, rc.top, rc.right - rc.left, rc.bottom - rc.top,
                           nullptr, nullptr, inst, nullptr);
  if (!g_hwnd) return 1;

  // 任务栏缩略图/Alt+Tab 用的是窗口的 WM_SETICON，不只看 WNDCLASSEX。
  SendMessageW(g_hwnd, WM_SETICON, ICON_BIG, reinterpret_cast<LPARAM>(hIconBig));
  SendMessageW(g_hwnd, WM_SETICON, ICON_SMALL, reinterpret_cast<LPARAM>(hIconSmall));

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
