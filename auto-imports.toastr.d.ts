// SillyTavern's script.js assigns `toastr.options = ...`, which makes TypeScript infer an empty JS namespace
// that shadows the UMD global from @types/toastr. Declare the global explicitly so the real types win.
declare const toastr: typeof import('toastr');
