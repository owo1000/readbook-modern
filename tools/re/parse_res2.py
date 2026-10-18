# -*- coding: utf-8 -*-
"""Strict resource parsing: DTEMPLATE auto (old/new), menus, strings, accels."""
import sys, io, os, json, struct
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
import pefile

# 样本目录：默认取环境变量 RB_SAMPLE，找不到就退回脚本同级的 sample/ 目录
SAMPLE = os.environ.get("RB_SAMPLE") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "sample")
# 输出根目录（默认 ./out）
OUT_DIR = os.environ.get("RB_OUT") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "out")

SCR = OUT_DIR
OUT = os.path.join(SCR, "out", "res_parsed")
os.makedirs(OUT, exist_ok=True)
RT = {4: "RT_MENU", 5: "RT_DIALOG", 6: "RT_STRING", 9: "RT_ACCELERATOR", 16: "RT_VERSION",
      3: "RT_ICON", 2: "RT_BITMAP", 1: "RT_CURSOR", 12: "RT_GROUP_CURSOR", 14: "RT_GROUP_ICON"}

def rname(e):
    if not e.name:
        return str(e.id)
    raw = e.name.string
    for enc in ('utf-16le', 'utf-16be'):
        s = raw.decode(enc, 'replace')
        if s and all(31 < ord(c) < 0x3000 for c in s):
            return s
    return raw.decode('latin1', 'replace')

def iter_res(pe):
    for t in pe.DIRECTORY_ENTRY_RESOURCE.entries:
        tname = RT.get(t.struct.Id, "T%d" % t.struct.Id)
        for e in t.directory.entries:
            name = rname(e)
            for lang in e.directory.entries:
                ds = lang.data.struct
                yield tname, name, pe.get_data(ds.OffsetToData, ds.Size)

class W:
    def __init__(self, b, new):
        self.b, self.p, self.new = b, 0, new
    def align(self):
        m = 3 if self.new else 1
        self.p = (self.p + m) & ~m
    def u16(self): v = struct.unpack_from('<H', self.b, self.p)[0]; self.p += 2; return v
    def u32(self): v = struct.unpack_from('<I', self.b, self.p)[0]; self.p += 4; return v
    def sz(self):
        if self.u16_at(self.p) == 0x0000:
            self.p += 2; return ""
        if self.u16_at(self.p) == 0xFFFF:
            self.p += 2; return "#%d" % self.u16()
        s = []; 
        while True:
            c = self.u16()
            if c == 0: break
            s.append(chr(c))
        if self.p & 1: pass
        return "".join(s)
    def u16_at(self, p): return struct.unpack_from('<H', self.b, p)[0]

CLS = {0x80: "Button", 0x81: "Edit", 0x82: "Static", 0x83: "ListBox", 0x84: "ScrollBar", 0x85: "ComboBox"}
STY = [(0x0001, "WS_TABSTOP"), (0x0002, "WS_GROUP"), (0x0004, "WS_THICKFRAME"), (0x0008, "WS_BORDER"),
       (0x0010, "WS_VISIBLE"), (0x0080, "WS_DISABLED"), (0x00010000, "WS_VSCROLL"),
       (0x00200000, "WS_HSCROLL"), (0x20000000, "WS_CAPTION"), (0x10000000, "WS_SYSMENU"),
       (0x00080000, "WS_DLGFRAME"), (0x04000000, "WS_MINIMIZEBOX"), (0x02000000, "WS_MAXIMIZEBOX"),
       (0x40000000, "WS_CHILD"), (0x80000000, "WS_POPUP")]

def names(v): return [n for b, n in STY if v & b]

def try_dialog(data, new):
    w = W(data, new)
    out = {"new_style": new}
    out["helpID"] = w.u32() if new else w.u16()
    out["exStyle"] = hex(w.u32()); st = w.u32(); out["style"] = hex(st)
    out["style_names"] = names(st)
    n = w.u16()
    if n > 500: raise ValueError("item count")
    out["rect"] = [w.u16(), w.u16(), w.u16(), w.u16()]
    out["menu"] = w.sz(); out["windowClass"] = w.sz(); out["title"] = w.sz()
    if st & 0x40:
        out["font_size"] = w.u16(); out["font"] = w.sz()
        if new:
            out["font_weight"] = w.u16(); out["italic"] = w.u16(); out["charset"] = w.u16()
    items = []
    w.align()
    for i in range(n):
        it = {"helpID": w.u32() if new else w.u16(), "exStyle": hex(w.u32()), "style": hex(w.u32())}
        it["style_names"] = names(int(it["style"], 16))
        it["rect"] = [w.u16(), w.u16(), w.u16(), w.u16()]
        it["id"] = w.u16() if new else w.u16()
        cls = w.sz()
        it["class"] = CLS.get(int(cls[1:]), "class#" + cls[1:]) if cls.startswith("#") else (cls or "Static")
        it["text"] = w.sz()
        extra = w.u16()
        if extra:
            if w.p + extra > len(data): raise ValueError("extra")
            w.p += extra
        w.align()
        items.append(it)
    out["items"] = items
    if w.p > len(data):
        raise ValueError("overrun")
    return out, w.p

def parse_dialog(data):
    cands = []
    for new in (True, False):
        try:
            d, used = try_dialog(data, new)
            score = 0
            if used == len(data): score += 100
            if d["items"] and all(0 < it["id"] < 0xFFFF for it in d["items"]): score += 10
            if any(it["text"] for it in d["items"]): score += 10
            cands.append((score, d, used))
        except Exception as ex:
            pass
    if not cands:
        raise ValueError("unparsable")
    cands.sort(key=lambda x: -x[0])
    return cands[0][1]

def parse_menu(data):
    ver, hsz = struct.unpack_from('<HH', data, 0)
    p = hsz
    items = []
    while p + 4 <= len(data):
        flags = struct.unpack_from('<H', data, p)[0]; p += 2
        if flags & 0x10:
            e = p
            while struct.unpack_from('<H', data, e)[0] != 0: e += 2
            text = data[p:e].decode('utf-16le', 'replace'); p = e + 2
            items.append({"popup": True, "text": text, "flags": hex(flags)})
        else:
            text = ""
            if not (flags & 0x800):
                e = p
                while struct.unpack_from('<H', data, e)[0] != 0: e += 2
                text = data[p:e].decode('utf-16le', 'replace'); p = e
            p += 2
            mid = struct.unpack_from('<H', data, p)[0]; p += 2
            items.append({"id": mid, "text": text, "flags": hex(flags)})
        if flags & 0x80:
            break
    return items

def parse_accel(data):
    out = []
    p = 0
    while p + 8 <= len(data):
        fvirt, key, cmd, pad = struct.unpack_from('<HHHH', data, p); p += 8
        mods = []
        if fvirt & 0x01: mods.append("VIRTKEY")
        if fvirt & 0x02: mods.append("NOINVERT")
        if fvirt & 0x04: mods.append("SHIFT")
        if fvirt & 0x08: mods.append("CONTROL")
        if fvirt & 0x10: mods.append("ALT")
        out.append({"virt": fvirt, "mods": mods, "key": key,
                    "keyname": (chr(key) if 32 < key < 127 else "VK_%02X" % key), "cmd": cmd})
    return out

res = {}
for path, tag in [(os.path.join(SAMPLE, "ReadBook.exe"), "main"), (os.path.join(SAMPLE, "PlayMidi.4rb"), "playmidi"),
                  (os.path.join(SAMPLE, "ReadTime.4RB"), "readtime"), (os.path.join(SAMPLE, "SetupWizard.4rb"), "setupwizard")]:
    pe = pefile.PE(path)
    dialogs, menus, strings, accels = {}, {}, {}, {}
    for tname, name, data in iter_res(pe):
        if tname == "RT_DIALOG":
            try: dialogs[name] = parse_dialog(data)
            except Exception as ex: dialogs[name] = {"error": str(ex), "size": len(data)}
        elif tname == "RT_MENU":
            try: menus[name] = parse_menu(data)
            except Exception as ex: menus[name] = {"error": str(ex)}
        elif tname == "RT_STRING":
            base = (int(name) - 1) * 16; p = 0
            for i in range(16):
                if p + 2 > len(data): break
                n = struct.unpack_from('<H', data, p)[0]; p += 2
                s = data[p:p+n*2].decode('utf-16le', 'replace'); p += n*2
                if s: strings[str(base + i)] = s
        elif tname == "RT_ACCELERATOR":
            accels[name] = parse_accel(data)
    res[tag] = dict(dialogs=dialogs, menus=menus, strings=strings, accels=accels)
    json.dump(res[tag], open(os.path.join(OUT, tag + "_v2.json"), 'w', encoding='utf-8'),
              ensure_ascii=False, indent=1)
    print(tag, "dialogs", len(dialogs), "menus", len(menus), "strings", len(strings), "accels", len(accels))
