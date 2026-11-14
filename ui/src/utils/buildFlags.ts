/**
 * [RECOVERED] ui/src/utils/buildFlags.ts
 *
 * Source lost between v1.6.39 and v1.6.56. Reconstructed from the shipped
 * bytecode `buildFlags-fbed5028.js.bin` (QuickJS, bytecode version 1).
 *
 * Evidence: amr_recovery/disasm/buildFlags-fbed5028.txt
 *   3 atoms, 1 function, 1 export, 0 strings
 *   <eval> is 4 bytes:  push_0 ; lnot ; put_var_ref0 ; return_undef
 *
 * `push_0` followed by `lnot` is the compiler's encoding of the literal `true`
 * (`!0`). So the whole module is a single compile-time boolean that is `true`
 * in this artifact. The artifact is the **dev** build
 * (`miniapp-glibc-aarch64-dev.amr`), which is consistent with a release build
 * baking the same module with `push_1` instead.
 *
 * Confidence: VALUE is exact (the module is provably `true`). NAME is inferred:
 * the export was mangled to the one-letter name `F`, so the original identifier
 * cannot be recovered. `IS_DEV_BUILD` is chosen because it is the only flag
 * whose dev/release split matches what the build produced. Rename it freely —
 * its two AMR consumers (`index`, `settingsPage`) are recovered in this same
 * tree and use the same name.
 */

// [RECOVERED] value is exact: `!0` === true
// [INFERRED] name
export const IS_DEV_BUILD = true;