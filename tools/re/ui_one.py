# -*- coding: utf-8 -*-
"""ui_one.py — 让 User32 亲自解析资源模板，我们只读结果（界面真值提取）

模式：
  ids   <模块>                     列出该模块的 RT_DIALOG 资源 ID
  dlg   <模块> <ID>                实例化一个对话框，导出标题/控件树 → out/ui_truth2/<mod>.<id>.json
  menus <模块>                     LoadMenu 后遍历菜单树 → out/ui_truth2/<mod>.menus.json

要点：
  * 模块用 LOAD_LIBRARY_AS_DATAFILE 映射，不执行模块代码；
  * CreateDialogIndirectParamW(hInstance, lpTemplate, hWndParent, dlgProc, initParam)
    —— 第 1 个参数是 hInstance，第 3 个才是父窗口；WS_CHILD 模板必须给真正的父窗口；
  * 每条模板单独起进程跑（打包模块的资源是压缩态，实例化必崩），崩溃只丢一条。
"""
import sys, io, os, json, ctypes as C
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
import pefile

# 输出根目录（默认 ./out）
OUT_DIR = os.environ.get("RB_OUT") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "out")

k32 = C.WinDLL('kernel32', use_last_error=True)
u32 = C.WinDLL('user32', use_last_error=True)

k32.LoadLibraryExW.argtypes = [C.c_wchar_p, C.c_void_p, C.c_uint32]
k32.LoadLibraryExW.restype = C.c_void_p
k32.FindResourceW.argtypes = [C.c_void_p, C.c_void_p, C.c_void_p]
k32.FindResourceW.restype = C.c_void_p
k32.LoadResource.argtypes = [C.c_void_p, C.c_void_p]
k32.LoadResource.restype = C.c_void_p
k32.LockResource.argtypes = [C.c_void_p]
k32.LockResource.restype = C.c_void_p
k32.FreeLibrary.argtypes = [C.c_void_p]
k32.GetModuleHandleW.argtypes = [C.c_wchar_p]
k32.GetModuleHandleW.restype = C.c_void_p
u32.CreateDialogIndirectParamW.argtypes = [C.c_void_p, C.c_void_p, C.c_void_p, C.c_void_p, C.c_void_p]
u32.CreateDialogIndirectParamW.restype = C.c_void_p
u32.EnumChildWindows.argtypes = [C.c_void_p, C.c_void_p, C.c_void_p]
u32.DestroyWindow.argtypes = [C.c_void_p]
u32.GetWindowTextW.argtypes = [C.c_void_p, C.c_wchar_p, C.c_int]
u32.GetWindowTextW.restype = C.c_int
u32.GetClassNameW.argtypes = [C.c_void_p, C.c_wchar_p, C.c_int]
u32.GetDlgCtrlID.argtypes = [C.c_void_p]
u32.GetDlgCtrlID.restype = C.c_int
u32.GetWindowLongW.argtypes = [C.c_void_p, C.c_int]
u32.GetWindowLongW.restype = C.c_long
u32.LoadMenuW.argtypes = [C.c_void_p, C.c_void_p]
u32.LoadMenuW.restype = C.c_void_p
u32.DestroyMenu.argtypes = [C.c_void_p]
u32.GetMenuItemCount.argtypes = [C.c_void_p]
u32.GetMenuItemCount.restype = C.c_int
u32.GetMenuStringW.argtypes = [C.c_void_p, C.c_uint, C.c_wchar_p, C.c_int, C.c_uint]
u32.GetMenuStringW.restype = C.c_int
u32.GetMenuItemID.argtypes = [C.c_void_p, C.c_int]
u32.GetMenuItemID.restype = C.c_uint
u32.GetSubMenu.argtypes = [C.c_void_p, C.c_int]
u32.GetSubMenu.restype = C.c_void_p
u32.GetMenuState.argtypes = [C.c_void_p, C.c_uint, C.c_uint]
u32.GetMenuState.restype = C.c_uint
u32.DefWindowProcW.argtypes = [C.c_void_p, C.c_uint, C.c_void_p, C.c_void_p]
u32.DefWindowProcW.restype = C.c_void_p
u32.RegisterClassExW.argtypes = [C.c_void_p]
u32.RegisterClassExW.restype = C.c_ushort
u32.CreateWindowExW.argtypes = [C.c_uint, C.c_wchar_p, C.c_wchar_p, C.c_uint, C.c_int, C.c_int,
                                C.c_int, C.c_int, C.c_void_p, C.c_void_p, C.c_void_p, C.c_void_p]
u32.CreateWindowExW.restype = C.c_void_p


class WNDCLASSEXW(C.Structure):
    _fields_ = [("cbSize", C.c_uint), ("style", C.c_uint), ("lpfnWndProc", C.c_void_p),
                ("cbClsExtra", C.c_int), ("cbWndExtra", C.c_int), ("hInstance", C.c_void_p),
                ("hIcon", C.c_void_p), ("hCursor", C.c_void_p), ("hbrBackground", C.c_void_p),
                ("lpszMenuName", C.c_wchar_p), ("lpszClassName", C.c_wchar_p), ("hIconSm", C.c_void_p)]


HOST = {"hwnd": 0, "proc": None}


def make_host_window():
    """WS_CHILD 模板必须挂在一个真正的父窗口下，这里注册一个极简窗口类当宿主。"""
    if HOST["hwnd"]:
        return HOST["hwnd"]

    def _proc(h, m, w, l):
        return u32.DefWindowProcW(h, m, w, l)

    proc = C.WINFUNCTYPE(C.c_void_p, C.c_void_p, C.c_uint, C.c_void_p, C.c_void_p)(_proc)
    wc = WNDCLASSEXW()
    wc.cbSize = C.sizeof(wc)
    wc.lpfnWndProc = C.cast(proc, C.c_void_p)
    wc.hInstance = k32.GetModuleHandleW(None)
    wc.lpszClassName = "RBHostWindowCls"
    u32.RegisterClassExW(C.byref(wc))
    HOST["hwnd"] = u32.CreateWindowExW(0, "RBHostWindowCls", "host", 0x00CF0000,
                                       0, 0, 400, 300, None, None, wc.hInstance, None)
    HOST["proc"] = proc
    return HOST["hwnd"]


def wt(h):
    b = C.create_unicode_buffer(4096)
    u32.GetWindowTextW(h, b, 4096)
    return b.value


def cls(h):
    b = C.create_unicode_buffer(256)
    u32.GetClassNameW(h, b, 256)
    return b.value


def res_ids(pe, type_id):
    for t in pe.DIRECTORY_ENTRY_RESOURCE.entries:
        if t.struct.Id == type_id:
            return [e.id for e in t.directory.entries if e.id is not None]
    return []


def one_dialog(path, rid):
    pe = pefile.PE(path)
    hm = k32.LoadLibraryExW(path, None, 2)
    hr = k32.FindResourceW(hm, C.c_void_p(rid), C.c_void_p(5))
    if not hr:
        return {"error": "FindResource failed"}
    p = k32.LockResource(k32.LoadResource(hm, hr))
    hdr = C.string_at(p, 24)
    style = int.from_bytes(hdr[12:16], 'little') if hdr[:4] == b'\x01\x00\xff\xff' else int.from_bytes(hdr[0:4], 'little')
    parent = make_host_window() if (style & 0x40000000) else None
    inst = k32.GetModuleHandleW(None)
    hdlg = u32.CreateDialogIndirectParamW(inst, C.c_void_p(p), parent, None, None)
    if not hdlg:
        return {"error": "create err=%d (style=0x%08x)" % (C.get_last_error(), style)}
    items = []
    CB = C.WINFUNCTYPE(C.c_bool, C.c_void_p, C.c_void_p)

    def cb(h, lp):
        items.append({"id": u32.GetDlgCtrlID(h), "class": cls(h), "text": wt(h),
                      "style": hex(u32.GetWindowLongW(h, -16) & 0xFFFFFFFF)})
        return True

    u32.EnumChildWindows(hdlg, CB(cb), None)
    res = {"title": wt(hdlg), "style": hex(style), "items": items}
    u32.DestroyWindow(hdlg)
    k32.FreeLibrary(hm)
    return res


def all_menus(path):
    pe = pefile.PE(path)
    hm = k32.LoadLibraryExW(path, None, 2)
    out = {}
    for rid in res_ids(pe, 4):
        hm2 = u32.LoadMenuW(hm, C.c_void_p(rid))
        if not hm2:
            out[str(rid)] = {"error": "LoadMenu %d" % C.get_last_error()}
            continue

        def rd(m):
            res = []
            for i in range(max(0, u32.GetMenuItemCount(m))):
                buf = C.create_unicode_buffer(1024)
                u32.GetMenuStringW(m, i, buf, 1024, 0x400)
                st = u32.GetMenuState(m, i, 0x400)
                mid = u32.GetMenuItemID(m, i)
                sub = u32.GetSubMenu(m, i)
                node = {"text": buf.value, "state": hex(st),
                        "id": None if mid in (0xFFFFFFFF, 0xFFFFFFFE) else mid}
                if sub:
                    node["sub"] = rd(sub)
                res.append(node)
            return res

        out[str(rid)] = rd(hm2)
        u32.DestroyMenu(hm2)
    k32.FreeLibrary(hm)
    return out


if __name__ == '__main__':
    mode = sys.argv[1]
    path = sys.argv[2]
    outdir = os.path.join(OUT_DIR, "ui_truth2")
    os.makedirs(outdir, exist_ok=True)
    tag = os.path.basename(path).split('.')[0]
    if mode == "ids":
        pe = pefile.PE(path)
        print(json.dumps(res_ids(pe, 5)))
    elif mode == "dlg":
        r = one_dialog(path, int(sys.argv[3]))
        json.dump(r, open(os.path.join(outdir, "%s.%s.json" % (tag, sys.argv[3])), 'w', encoding='utf-8'),
                  ensure_ascii=False, indent=1)
        print(("ok" if "items" in r else "FAIL") + " dlg " + sys.argv[3] + " " + r.get("error", ""))
    elif mode == "menus":
        r = all_menus(path)
        json.dump(r, open(os.path.join(outdir, "%s.menus.json" % tag), 'w', encoding='utf-8'),
                  ensure_ascii=False, indent=1)
        print("menus", len(r))
