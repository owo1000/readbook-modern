// Ghidra script: stats + string/xref dump + decompile functions referencing filters.
// positional args: outFile, filterFile(optional), dumpAllStrings(true/false), maxFuncs
import ghidra.app.script.GhidraScript;
import ghidra.app.decompiler.*;
import ghidra.program.model.address.Address;
import ghidra.program.model.listing.*;
import ghidra.program.model.symbol.*;
import java.io.*;
import java.util.*;

public class DumpInfo extends GhidraScript {
    @Override
    public void run() throws Exception {
        String[] a = getScriptArgs();
        String outPath = a.length > 0 ? a[0] : "ghidra_dump.txt";
        String filterFile = a.length > 1 ? a[1] : "";
        boolean dumpAllStrings = a.length > 2 && a[2].equalsIgnoreCase("true");
        int maxFuncs = a.length > 3 ? Integer.parseInt(a[3]) : 80;

        List<String> filters = new ArrayList<>();
        if (!filterFile.isEmpty() && new File(filterFile).isFile()) {
            for (String line : java.nio.file.Files.readAllLines(new File(filterFile).toPath())) {
                if (!line.trim().isEmpty()) filters.add(line.trim());
            }
        }

        PrintWriter out = new PrintWriter(new BufferedWriter(new FileWriter(outPath)));
        Program prog = getCurrentProgram();
        out.println("PROGRAM " + prog.getName() + " imageBase=" + prog.getImageBase()
                + " blocks=" + prog.getMemory().getNumAddressRanges());
        out.println("FUNCTIONS " + prog.getFunctionManager().getFunctionCount());

        List<Data> strs = new ArrayList<>();
        for (Data d : prog.getListing().getDefinedData(true)) {
            if (d != null && d.hasStringValue() && d.getValue() != null) strs.add(d);
        }
        out.println("DEFINED_STRING_DATA " + strs.size());
        if (dumpAllStrings) {
            for (Data d : strs) out.println("STR " + d.getAddress() + " | "
                    + String.valueOf(d.getValue()).replace("\n", "\\n"));
        }

        Set<Function> targets = new LinkedHashSet<>();
        int matchCount = 0;
        for (Data d : strs) {
            String s = String.valueOf(d.getValue());
            String low = s.toLowerCase();
            for (String f : filters) {
                if (low.contains(f.toLowerCase())) {
                    matchCount++;
                    out.println("MATCH " + d.getAddress() + " <" + f + "> " + s.replace("\n", "\\n"));
                    ReferenceIterator refs = prog.getReferenceManager().getReferencesTo(d.getAddress());
                    while (refs.hasNext()) {
                        Reference r = refs.next();
                        Function fn = prog.getFunctionManager().getFunctionContaining(r.getFromAddress());
                        if (fn != null) {
                            out.println("   XREF " + r.getFromAddress() + " in " + fn.getName()
                                    + " @ " + fn.getEntryPoint());
                            targets.add(fn);
                        } else {
                            out.println("   XREF " + r.getFromAddress() + " (no function)");
                        }
                    }
                    break;
                }
            }
        }
        out.println("MATCHES " + matchCount + " TARGET_FUNCS " + targets.size());

        DecompInterface dec = new DecompInterface();
        dec.openProgram(prog);
        int n = 0;
        for (Function fn : targets) {
            if (n++ >= maxFuncs) break;
            out.println();
            out.println("/* ============ " + fn.getName() + " @ " + fn.getEntryPoint() + " ============ */");
            DecompileResults res = dec.decompileFunction(fn, 120, monitor);
            if (res != null && res.decompileCompleted()) out.println(res.getDecompiledFunction().getC());
            else out.println("// decompile failed: " + (res == null ? "null" : res.getErrorMessage()));
        }
        dec.dispose();
        out.close();
        println("DumpInfo wrote " + outPath + " targets=" + targets.size());
    }
}
