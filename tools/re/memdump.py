# -*- coding: utf-8 -*-
"""Generic 'decompress-in-memory' dumper.

Launches a PE in a sandbox, waits until the image's in-memory PE header no longer
matches the on-disk (packed) header, then dumps SizeOfImage bytes from ImageBase
into a memory image file. OEP/imports/resources come straight from the restored header.
"""
import sys, io, os, time, struct, ctypes as C
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')

k32 = C.WinDLL('kernel32', use_last_error=True)
PROCESS_ALL = 0x1F0FFF

class STARTUPINFOA(C.Structure):
    _fields_ = [("cb", C.c_uint32), ("lpReserved", C.c_char_p), ("lpDesktop", C.c_char_p),
                ("lpTitle", C.c_char_p), ("dwX", C.c_uint32), ("dwY", C.c_uint32),
                ("dwXSize", C.c_uint32), ("dwYSize", C.c_uint32), ("dwXCountChars", C.c_uint32),
                ("dwYCountChars", C.c_uint32), ("dwFillAttribute", C.c_uint32),
                ("dwFlags", C.c_uint32), ("wShowWindow", C.c_uint16), ("cbReserved2", C.c_uint16),
                ("lpReserved2", C.c_void_p), ("hStdInput", C.c_void_p),
                ("hStdOutput", C.c_void_p), ("hStdError", C.c_void_p)]

class PROCESS_INFORMATION(C.Structure):
    _fields_ = [("hProcess", C.c_void_p), ("hThread", C.c_void_p),
                ("dwProcessId", C.c_uint32), ("dwThreadId", C.c_uint32)]

def rpm(h, addr, size):
    buf = C.create_string_buffer(size)
    got = C.c_size_t(0)
    if not k32.ReadProcessMemory(h, C.c_void_p(addr), buf, size, C.byref(got)):
        return None
    return buf.raw[:got.value]

def hdr_entry(h, base):
    hdr = rpm(h, base, 0x400)
    if hdr is None or hdr[:2] != b'MZ':
        return None
    e = struct.unpack_from('<I', hdr, 0x3c)[0]
    if e + 0x40 > len(hdr) or hdr[e:e+4] != b'PE\0\0':
        return None
    magic = struct.unpack_from('<H', hdr, e + 0x18)[0]
    opt = e + 0x18
    entry = struct.unpack_from('<I', hdr, opt + 0x10)[0]
    sizeimg = struct.unpack_from('<I', hdr, opt + 0x38)[0]
    ep_off = opt + 0x10
    return dict(e_lfanew=e, magic=magic, entry=entry, sizeimg=sizeimg, hdr=hdr, ep_off=ep_off)

def dump(path, base, outpath, timeout=12.0, need_change=True):
    si = STARTUPINFOA(); si.cb = C.sizeof(si)
    pi = PROCESS_INFORMATION()
    wd = os.path.dirname(path)
    if not k32.CreateProcessA(path.encode(), None, None, None, False, 0, None,
                              wd.encode(), C.byref(si), C.byref(pi)):
        raise OSError("CreateProcess failed %d" % C.get_last_error())
    print("pid", pi.dwProcessId, "base 0x%x" % base)
    h = pi.hProcess
    t0 = time.time()
    orig = hdr_entry(h, base)
    packed_entry = orig['entry'] if orig else None
    ok = False
    while time.time() - t0 < timeout:
        cur = hdr_entry(h, base)
        if cur and (not need_change or cur['entry'] != packed_entry):
            print("header changed: entry 0x%x -> 0x%x, sizeimg 0x%x (t=%.2fs)" % (
                packed_entry or 0, cur['entry'], cur['sizeimg'], time.time() - t0))
            ok = True
            break
        if k32.WaitForSingleObject(h, 30) == 0:
            print("process exited before unpack detected"); break
    cur = hdr_entry(h, base) or orig
    if not cur:
        print("no header readable"); return False
    img = rpm(h, base, cur['sizeimg'])
    if img is None:
        print("ReadProcessMemory failed", C.get_last_error()); return False
    open(outpath, 'wb').write(img)
    print("wrote", outpath, len(img), "bytes; entry=0x%x" % cur['entry'])
    k32.TerminateProcess(h, 0)
    k32.CloseHandle(pi.hThread); k32.CloseHandle(h)
    return ok

if __name__ == '__main__':
    path, base, out = sys.argv[1], int(sys.argv[2], 0), sys.argv[3]
    dump(path, base, out)
