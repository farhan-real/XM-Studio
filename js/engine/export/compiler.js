/**
 * js/engine/export/compiler.js - Multithreaded background audio and visualizer compiler via Web Worker.
 */
(function(window) {
  function AudioCompiler() {
    this.isCompiling = false;
    this.isPreload = false;
    this.activeTrackId = null;
    this.worker = null;
    this.jobId = 0;
  }

  AudioCompiler.prototype.ensureWorker = function() {
    if (!this.worker) {
      this.worker = new Worker('js/engine/workers/worker.js');
    }
    return this.worker;
  };

  AudioCompiler.prototype.init = function() {
    if (!this.worker && !this.isCompiling) {
      try {
        this.ensureWorker();
      } catch (err) {
        console.error('[AudioCompiler] Worker instantiation failed:', err);
        throw err;
      }
    }
  };

  AudioCompiler.prototype.compile = function(buffer, format, onProgress, onComplete, onError) {
    if (!buffer || buffer.byteLength === 0) {
      const err = new Error('Cannot compile: Audio buffer is empty or missing.');
      console.error('[AudioCompiler]', err);
      if (onError) onError(err);
      return;
    }
    if (!format) {
      const err = new Error('AudioCompiler.compile error: Target format parameter is required.');
      console.error('[AudioCompiler]', err);
      if (onError) onError(err);
      return;
    }
    if (!window.XMAudio || !window.XMAudio.player || !window.XMAudio.player.context || typeof window.XMAudio.player.context.sampleRate !== 'number') {
      const err = new Error('AudioCompiler error: AudioContext is not initialized or missing sampleRate.');
      console.error('[AudioCompiler]', err);
      if (onError) onError(err);
      return;
    }

    if (this.isCompiling) this.cancel();
    const self = this;
    const myJobId = ++self.jobId;
    self.isCompiling = true;
    self.isPreload = false;

    try {
      const currentWorker = self.ensureWorker();

      currentWorker.onmessage = function(e) {
        if (self.worker !== currentWorker || !self.isCompiling || self.isPreload) return;
        const msg = e.data;
        if (!msg || msg.jobId !== myJobId) return;

        if (msg.type === 'progress') {
          if (onProgress) onProgress(msg.progress);
        } else if (msg.type === 'complete') {
          self.resetJob();
          if (onComplete) onComplete(msg.blob, msg.visData, msg.visFps, msg.duration, msg.engine, msg.channels);
          if (document.hidden && !self.isCompiling) self.terminateWorker();
        } else if (msg.type === 'error') {
          self.resetJob();
          const err = new Error(`Worker compilation failed: ${msg.message}`);
          console.error('[AudioCompiler]', err);
          if (onError) onError(err);
        }
      };

      currentWorker.onerror = function(err) {
        if (self.worker !== currentWorker || !self.isCompiling || self.isPreload) return;
        self.terminateWorker();
        console.error('[AudioCompiler] Web Worker error:', err);
        if (onError) onError(err);
      };

      const targetSampleRate = window.XMAudio.player.context.sampleRate;
      const copy = buffer.slice(0);
      currentWorker.postMessage({
        type: 'compile',
        jobId: myJobId,
        buffer: copy,
        format: format,
        sampleRate: targetSampleRate
      }, [copy]);
    } catch (e) {
      self.resetJob();
      console.error('[AudioCompiler] compile execution failed:', e);
      if (onError) onError(e);
    }
  };

  AudioCompiler.prototype.compilePreload = function(buffer, format, trackId, onComplete, onError) {
    if (this.isCompiling && !this.isPreload) return;
    if (!buffer || buffer.byteLength === 0) {
      const err = new Error(`Cannot preload empty buffer for track ${trackId}.`);
      console.error('[AudioCompiler]', err);
      if (onError) onError(err);
      return;
    }
    if (!format) {
      const err = new Error(`Cannot preload without format parameter for track ${trackId}.`);
      console.error('[AudioCompiler]', err);
      if (onError) onError(err);
      return;
    }
    if (!trackId) {
      const err = new Error('Cannot preload without valid trackId.');
      console.error('[AudioCompiler]', err);
      if (onError) onError(err);
      return;
    }

    if (this.isCompiling) this.cancel();
    const self = this;
    const myJobId = ++self.jobId;
    self.isCompiling = true;
    self.isPreload = true;
    self.activeTrackId = trackId;

    try {
      const currentWorker = self.ensureWorker();

      currentWorker.onmessage = function(e) {
        if (self.worker !== currentWorker || !self.isCompiling || !self.isPreload || self.activeTrackId !== trackId) return;
        const msg = e.data;
        if (!msg || msg.jobId !== myJobId) return;

        if (msg.type === 'complete') {
          self.resetJob();
          if (onComplete) onComplete(msg.blob, msg.visData, msg.visFps, msg.duration, msg.engine, msg.channels);
        } else if (msg.type === 'error') {
          self.resetJob();
          const err = new Error(`Worker preload failed: ${msg.message}`);
          console.error('[AudioCompiler]', err);
          if (onError) onError(err);
        }
      };

      currentWorker.onerror = function(err) {
        if (self.worker !== currentWorker || !self.isCompiling || !self.isPreload || self.activeTrackId !== trackId) return;
        self.terminateWorker();
        console.error('[AudioCompiler] Web Worker preload error:', err);
        if (onError) onError(err);
      };

      const targetSampleRate = (window.XMAudio && window.XMAudio.player && window.XMAudio.player.context && typeof window.XMAudio.player.context.sampleRate === 'number')
        ? window.XMAudio.player.context.sampleRate
        : 48000;
      const copy = buffer.slice(0);
      currentWorker.postMessage({
        type: 'compile',
        jobId: myJobId,
        buffer: copy,
        format: format,
        sampleRate: targetSampleRate
      }, [copy]);
    } catch (e) {
      self.resetJob();
      console.error('[AudioCompiler] compilePreload execution error:', e);
      if (onError) onError(e);
    }
  };

  AudioCompiler.prototype.resetJob = function() {
    this.isCompiling = false;
    this.isPreload = false;
    this.activeTrackId = null;
    if (this.worker) {
      this.worker.onmessage = null;
      this.worker.onerror = null;
    }
  };

  AudioCompiler.prototype.terminateWorker = function() {
    this.resetJob();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  };

  AudioCompiler.prototype.cleanup = function() {
    this.terminateWorker();
  };

  AudioCompiler.prototype.releaseIdleWorker = function() {
    if (!this.isCompiling && this.worker) {
      this.terminateWorker();
    }
  };

  AudioCompiler.prototype.cancel = function() {
    this.jobId++;
    if (this.isCompiling) {
      this.terminateWorker();
    } else {
      this.resetJob();
    }
  };

  Object.defineProperty(AudioCompiler.prototype, 'isCompilingActive', {
    get: function() { return this.isCompiling && !this.isPreload; }
  });

  window.AudioCompiler = new AudioCompiler();
})(window);