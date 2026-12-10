/**
 * js/engine/workers/openmpt.js - Shared WASM+SIMD OpenMPT loader and module helper for Workers.
 */
/* global importScripts */
(function(self) {
  const SIMD_PROBE = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123,
    3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11
  ]);
  const SUPPORTS_SIMD = typeof WebAssembly !== 'undefined' &&
    typeof WebAssembly.validate === 'function' &&
    WebAssembly.validate(SIMD_PROBE);

  let readyPromise = null;

  function ready() {
    if (readyPromise) return readyPromise;
    readyPromise = (async () => {
      if (SUPPORTS_SIMD) {
        importScripts('../../libopenmptsimd.js');
        if (typeof self.createOpenMptSimd !== 'function') {
          throw new Error('Failed to load libopenmpt SIMD runtime.');
        }
        return await self.createOpenMptSimd({
          locateFile: (f) => '../../' + f,
          print: (t) => console.log('[libopenmpt SIMD]', t),
          printErr: (t) => console.error('[libopenmpt SIMD Error]', t)
        });
      }
      importScripts('../../libopenmptwasm.js');
      if (typeof self.createOpenMptWasm !== 'function') {
        throw new Error('Failed to load libopenmpt WASM runtime.');
      }
      return await self.createOpenMptWasm({
        locateFile: (f) => '../../' + f,
        print: (t) => console.log('[libopenmpt WASM]', t),
        printErr: (t) => console.error('[libopenmpt WASM Error]', t)
      });
    })().catch((err) => {
      readyPromise = null;
      throw err;
    });
    return readyPromise;
  }

  function getMetaStr(mod, modPtr, key) {
    const kp = mod._malloc(key.length + 1);
    if (!kp) return '';
    try {
      for (let i = 0; i < key.length; i++) mod.HEAPU8[kp + i] = key.charCodeAt(i);
      mod.HEAPU8[kp + key.length] = 0;
      const rp = mod._openmpt_module_get_metadata(modPtr, kp);
      if (!rp) return '';
      const val = mod.UTF8ToString(rp);
      mod._openmpt_free_string(rp);
      return val;
    } finally {
      mod._free(kp);
    }
  }

  function createModule(mod, buffer, repeatCount) {
    const byteArray = new Uint8Array(buffer);
    if (!byteArray || byteArray.byteLength === 0) {
      throw new Error('Empty module buffer received.');
    }
    const ptrToFile = mod._malloc(byteArray.byteLength);
    if (!ptrToFile) throw new Error('Failed to allocate WASM memory for module.');
    let modulePtr = 0;
    try {
      mod.HEAPU8.set(byteArray, ptrToFile);
      modulePtr = mod._openmpt_module_create_from_memory(ptrToFile, byteArray.byteLength, 0, 0, 0);
    } finally {
      mod._free(ptrToFile);
    }
    if (!modulePtr) throw new Error('Could not parse tracker module (null pointer returned).');

    mod._openmpt_module_set_render_param(modulePtr, 3, 4);
    mod._openmpt_module_set_render_param(modulePtr, 4, 5);
    mod._openmpt_module_set_render_param(modulePtr, 2, 100);

    const meta = {};
    const keys = ['title', 'artist', 'type_long', 'tracker', 'message'];
    for (let i = 0; i < keys.length; i++) {
      meta[keys[i]] = getMetaStr(mod, modulePtr, keys[i]);
    }
    if (!meta.type_long && !meta.tracker) {
      mod._openmpt_module_destroy(modulePtr);
      throw new Error('OpenMPT failed to detect tracker format (type_long/tracker).');
    }

    const ch = mod._openmpt_module_get_num_channels(modulePtr);
    if (typeof ch !== 'number' || ch <= 0) {
      mod._openmpt_module_destroy(modulePtr);
      throw new Error(`OpenMPT reported invalid channel count: ${ch}`);
    }
    meta.channels = ch;

    mod._openmpt_module_set_repeat_count(modulePtr, 0);
    const rawDur = mod._openmpt_module_get_duration_seconds(modulePtr);
    if (!isFinite(rawDur) || rawDur <= 0) {
      mod._openmpt_module_destroy(modulePtr);
      throw new Error(`Invalid duration reported by libopenmpt: ${rawDur}s`);
    }
    meta.duration = rawDur;

    const targetRepeat = (typeof repeatCount === 'number') ? repeatCount : -1;
    mod._openmpt_module_set_repeat_count(modulePtr, targetRepeat);
    return { modulePtr, meta };
  }

  self.XMOpenMpt = {
    supportsSimd: SUPPORTS_SIMD,
    ready,
    createModule
  };
})(self);