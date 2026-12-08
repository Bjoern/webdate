export function stereoOutput(context, destination) {
  const input = context.createGain();
  input.channelCount = 2;
  input.channelCountMode = "explicit"; // Duplicate mono sources into both channels.
  const split = context.createChannelSplitter(2),
    merge = context.createChannelMerger(2);
  input.connect(split);
  const levels = [0, 1].map((channel) => {
    const gain = context.createGain();
    split.connect(gain, channel);
    gain.connect(merge, 0, channel);
    return gain.gain;
  });
  merge.connect(destination);
  return { input, levels, disconnect: () => merge.disconnect() };
}

export function samplePlayback(assets, context, master) {
  const buffers = new Map(), activePlayers = new Set();
  function decode(key) {
    if (!buffers.has(key)) {
      const bytes = Uint8Array.from(
        atob(assets[key].data),
        (c) => c.charCodeAt(0),
      );
      buffers.set(
        key,
        context().decodeAudioData(bytes.buffer.slice(0)).then((buffer) => ({
          buffer,
        })).catch((error) => {
          buffers.delete(key);
          throw error;
        }),
      );
    }
    return buffers.get(key);
  }

  function player(isFile) {
    let onEvent;
    let key, source, output, decoded, loading, playing = false;
    let rate = 1, remaining = 1, offset = 0, begin = 0, end = 0;
    let anchor = 0, origin = 0, loops = 0, left = 1, right = 1, fadeEnd;
    let fadeStart = 0, fromLeft = 1, fromRight = 1;
    const now = () => context()?.currentTime ?? 0;
    const length = () => assets[key]?.length || decoded?.buffer.duration || 0;
    const bounds = () => {
      const hi = end > begin ? Math.min(length(), end) : length();
      return [Math.max(0, Math.min(begin, hi)), hi];
    };
    function position() {
      if (!source) return { offset, loops: 0 };
      const [lo, hi] = bounds(), span = hi - lo;
      const travel = (now() - anchor) * Math.abs(rate);
      const first = rate < 0 ? origin - lo : hi - origin;
      if (travel < first || !span) {
        return { offset: origin + (now() - anchor) * rate, loops: 0 };
      }
      const past = Math.max(0, travel - first);
      const wraps = 1 + Math.floor(past / span);
      if (wraps >= remaining) {
        return { offset: rate < 0 ? lo : hi, loops: remaining - 1 };
      }
      return {
        offset: rate < 0 ? hi - past % span : lo + past % span,
        loops: wraps,
      };
    }
    function detach() {
      if (!source) return;
      source.onended = null;
      source.stop();
      source.disconnect();
      source = undefined;
    }
    function capture() {
      const at = position();
      offset = at.offset;
      remaining -= at.loops;
      loops = 0;
      detach();
    }
    function idle() {
      if (!playing && fadeEnd == null) {
        activePlayers.delete(api);
        onEvent = undefined;
        output?.disconnect();
        output = undefined;
      }
    }
    function stop() {
      playing = false;
      detach();
      offset = 0;
      idle();
    }
    function gains() {
      if (!output) {
        output = stereoOutput(context(), master());
        applyVolume();
      }
      return output;
    }
    function volumeAt(time) {
      if (fadeEnd == null || time >= fadeEnd) return [left, right];
      const progress = (time - fadeStart) / (fadeEnd - fadeStart);
      return [
        fromLeft + progress * (left - fromLeft),
        fromRight + progress * (right - fromRight),
      ];
    }
    function applyVolume() {
      const time = now(), current = volumeAt(time);
      output.levels.forEach((level, index) => {
        level.cancelScheduledValues(time);
        level.setValueAtTime(current[index], time);
        if (fadeEnd > time) {
          level.linearRampToValueAtTime(index ? right : left, fadeEnd);
        }
      });
    }
    function start() {
      if (!playing || source || !decoded || !context() || rate === 0) return;
      const [lo, hi] = bounds();
      if (hi <= lo) {
        stop();
        return;
      }
      const ctx = context(), buffer = decoded.buffer;
      let startOffset = Math.min(hi, Math.max(isFile ? 0 : lo, offset));
      if (rate < 0 && startOffset <= lo) startOffset = hi;
      const src = ctx.createBufferSource();
      if (rate < 0 && !decoded.reverse) {
        const reversed = ctx.createBuffer(
          buffer.numberOfChannels,
          buffer.length,
          buffer.sampleRate,
        );
        for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
          reversed.copyToChannel(
            buffer.getChannelData(ch).slice().reverse(),
            ch,
          );
        }
        decoded.reverse = reversed;
      }
      src.buffer = rate < 0 ? decoded.reverse : buffer;
      src.playbackRate.value = Math.abs(rate);
      src.loop = remaining > 1;
      src.loopStart = rate < 0 ? Math.max(0, buffer.duration - hi) : lo;
      src.loopEnd = rate < 0 ? buffer.duration - lo : hi;
      src.connect(gains().input);
      source = src;
      origin = startOffset;
      anchor = now();
      src.onended = () => {
        if (source !== src) return;
        // Deliver any wraps since the last animation frame before finishing.
        notifyLoops();
        if (source !== src) return;
        const callback = onEvent;
        stop();
        callback?.("finish");
      };
      src.start(
        anchor,
        rate < 0 ? Math.max(0, buffer.duration - origin) : origin,
      );
      if (Number.isFinite(remaining)) {
        const first = rate < 0 ? origin - lo : hi - origin;
        src.stop(
          anchor + (first + (remaining - 1) * (hi - lo)) / Math.abs(rate),
        );
      }
    }
    function notifyLoops() {
      const current = source, count = position().loops;
      while (current && current === source && loops < count) {
        loops++;
        onEvent?.("loop");
      }
    }
    function tick() {
      if (!context()) return;
      if (playing && !decoded && loading !== key) {
        const requested = loading = key;
        decode(key).then((result) => {
          if (requested === key) {
            decoded = result;
            start();
          }
        }).catch((error) => {
          if (requested === key) {
            loading = undefined;
            stop();
          }
          console.warn("Could not decode " + requested, error);
        });
      }
      start();
      notifyLoops();
      if (fadeEnd != null && now() >= fadeEnd) {
        const callback = onEvent;
        fadeEnd = undefined;
        idle();
        callback?.("fade");
      }
    }
    const api = {
      tick,
      load(path) {
        stop();
        key = path;
        decoded = loading = undefined;
        begin = end = 0;
      },
      play(count = 1, callback) {
        if (!key) return false;
        detach();
        remaining = count === 0
          ? Infinity
          : Math.max(1, Math.floor(count || 1));
        loops = 0;
        playing = true;
        onEvent = callback;
        activePlayers.add(api);
        tick();
        return true;
      },
      stop,
      pause() {
        capture();
        playing = false;
        idle();
      },
      playing: () => playing,
      offset: () => position().offset,
      seek(value) {
        capture();
        offset = Math.max(0, value);
        start();
      },
      rate(value) {
        capture();
        rate = value;
        start();
      },
      range(a, b) {
        capture();
        begin = a;
        end = b || 0;
        start();
      },
      volume(l, r, fade, callback) {
        const time = now();
        [fromLeft, fromRight] = volumeAt(time);
        fadeStart = time;
        left = l;
        right = r;
        fadeEnd = fade > 0 ? time + fade : undefined;
        if (output) applyVolume();
        if (fadeEnd != null) {
          onEvent = callback;
          activePlayers.add(api);
        }
        idle();
      },
      currentVolume: () => volumeAt(now()),
    };
    return api;
  }
  return {
    player,
    decode,
    tick: () => {
      for (const p of activePlayers) p.tick();
    },
  };
}
