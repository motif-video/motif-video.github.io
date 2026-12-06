/* ==========================================================================
   MoTIF Interactive Player Engine (v2)
   - Lazy data-src mounting & WebMediaPlayer recycling via IntersectionObserver
   - ReadyState-guarded non-thrashing multi-video sync (smooth over GitHub Pages)
   - 24 FPS bounding-box canvas overlays, nested tabs, portrait zoom, lightbox
   ========================================================================== */

(function () {
  'use strict';

  function attachVid(v) {
    var ds = v.getAttribute('data-src');
    if (ds && !v.getAttribute('src')) {
      v.preload = 'auto';
      v.setAttribute('src', ds);
      v.load();
    }
  }

  function detachVid(v) {
    if (v.getAttribute('data-src') && v.getAttribute('src')) {
      v.pause();
      v._mt = null;
      v._hk = 0;
      v.removeAttribute('src');
      v.preload = 'none';
      v.load();
    }
  }

  /* --- 1. Synchronized Scrubbing Units --- */
  var units = [];

  function ScrubUnit(unit) {
    var s = this;
    s.unit = unit;
    s.vids = [].slice.call(unit.querySelectorAll('video[data-role=v]'));
    if (!s.vids.length) { s.vids = null; return; }
    s.N = +unit.getAttribute('data-n') || 121;
    s.FPS = +unit.getAttribute('data-fps') || 24;
    s.master = s.vids[0];
    s.pp = unit.querySelector('[data-role=pp]');
    s.scrub = unit.querySelector('[data-role=scrub]');
    s.fl = unit.querySelector('[data-role=fl]');
    s.bx = unit.querySelector('[data-role=bx]');
    s.phs = [].slice.call(unit.querySelectorAll('.ph'));
    s.playing = false;
    s.want = true;
    s.near = false;
    s.visible = false;
    s.active = false;
    s.mounted = false;
    s.lastSync = 0;
    s.targetTime = null;
    s.playTimer = null;

    s.isShown = function () {
      return s.unit.offsetParent !== null;
    };

    s.mount = function () {
      if (s.mounted) return;
      s.mounted = true;
      s.vids.forEach(attachVid);
    };

    s.unmount = function () {
      if (!s.mounted) return;
      s.pauseAll();
      s.mounted = false;
      s.vids.forEach(detachVid);
    };

    s.readout = function (f) {
      var N = s.N;
      f = ((Math.round(f) % N) + N) % N;
      if (s.scrub) s.scrub.value = f;
      if (s.fl) s.fl.textContent = f + ' / ' + (N - 1);
      s.phs.forEach(function (p) { p.style.left = (100 * f / (N - 1)) + '%'; });
    };

    function clampTime(v, t) {
      var d = v.duration;
      if (!d || !isFinite(d)) return Math.max(t, 0);
      return Math.min(Math.max(t, 0), Math.max(0, d - 0.001));
    }

    s.setAll = function (t, force) {
      s.mount();
      s.targetTime = t;
      s.vids.forEach(function (v) {
        if (v.readyState < 1) {
          v._pendingSeek = t;
          return;
        }
        var tt = clampTime(v, t);
        if (!force && v.seeking) {
          v._pendingSeek = tt;
          return;
        }
        v._pendingSeek = null;
        if (force || Math.abs(v.currentTime - tt) > 0.02) {
          try { v.currentTime = tt; } catch (e) {}
        }
      });
    };

    s.seek = function (f, force) {
      var N = s.N;
      f = ((f % N) + N) % N;
      s.setAll((f + 0.5) / s.FPS, !!force);
      s.readout(f);
    };

    s.pauseAll = function () {
      if (s.playTimer) { clearTimeout(s.playTimer); s.playTimer = null; }
      s.playing = false;
      s.vids.forEach(function (v) {
        v.playbackRate = 1;
        v.pause();
      });
      if (s.pp) { s.pp.innerHTML = '&#9654;'; s.pp.classList.add('paused'); }
    };

    s.startNow = function () {
      if (s.playTimer) { clearTimeout(s.playTimer); s.playTimer = null; }
      if (!s.isShown() || document.hidden || !s.want || !s.active) { s.pauseAll(); return; }
      var mt = s.targetTime != null
        ? s.targetTime
        : (s.master.readyState >= 1 ? s.master.currentTime : 0);
      s.targetTime = null;
      s.playing = true;
      s.vids.forEach(function (v) {
        v._pendingSeek = null;
        v.playbackRate = 1;
        if (v.readyState >= 1) {
          var tt = clampTime(v, mt);
          if (Math.abs(v.currentTime - tt) > 0.04) {
            try { v.currentTime = tt; } catch (e) {}
          }
        }
        v.play().catch(function () {});
      });
      if (s.pp) { s.pp.innerHTML = '&#9208;'; s.pp.classList.remove('paused'); }
    };

    s.playAll = function () {
      if (!s.isShown() || document.hidden) { s.pauseAll(); return; }
      s.mount();
      if (s.playing) return;
      var allReady = s.vids.every(function (v) { return v.readyState >= 3; });
      if (allReady) {
        s.startNow();
        return;
      }
      if (s.pp) { s.pp.innerHTML = '&#9208;'; s.pp.classList.remove('paused'); }
      if (!s.playTimer) {
        s.playTimer = setTimeout(function () {
          s.playTimer = null;
          s.startNow();
        }, 1200);
      }
    };

    s.go = function () {
      if (!s.isShown()) { s.unmount(); return; }
      if (s.near) s.mount();
      else s.unmount();
      if (s.want && s.visible && s.active && !document.hidden && s.isShown()) s.playAll();
      else s.pauseAll();
    };

    function hookVideo(v) {
      if (v._syncHooked) return;
      v._syncHooked = true;
      v.addEventListener('canplay', function () {
        if (s.playTimer && s.vids.every(function (x) { return x.readyState >= 3; })) {
          s.startNow();
        }
      });
      v.addEventListener('loadeddata', function () {
        if (s.playTimer && s.vids.every(function (x) { return x.readyState >= 3; })) {
          s.startNow();
          return;
        }
        var refT = s.targetTime != null
          ? s.targetTime
          : (s.master.readyState >= 1 ? s.master.currentTime : 0);
        var tt = clampTime(v, refT);
        v._pendingSeek = null;
        if (Math.abs(v.currentTime - tt) > 0.04) {
          try { v.currentTime = tt; } catch (e) {}
        }
        if (s.playing) v.play().catch(function () {});
      });
      v.addEventListener('seeked', function () {
        if (!s.playing && v._pendingSeek != null) {
          var tt = clampTime(v, v._pendingSeek);
          v._pendingSeek = null;
          if (Math.abs(v.currentTime - tt) > 0.02) {
            try { v.currentTime = tt; } catch (e) {}
          }
        }
      });
    }

    s.vids.forEach(hookVideo);

    if (s.pp) s.pp.onclick = function () {
      s.want = !s.playing;
      if (s.want) {
        units.forEach(function (u) {
          if (u !== s && u.playing) { u.active = false; u.pauseAll(); }
        });
        s.active = true;
        s.visible = true;
        s.near = true;
      }
      s.go();
    };
    var pv = unit.querySelector('[data-role=pv]');
    var nx = unit.querySelector('[data-role=nx]');
    if (pv) pv.onclick = function () { s.want = false; s.pauseAll(); s.seek(Math.round((s.targetTime != null ? s.targetTime : s.master.currentTime) * s.FPS) - 1, true); };
    if (nx) nx.onclick = function () { s.want = false; s.pauseAll(); s.seek(Math.round((s.targetTime != null ? s.targetTime : s.master.currentTime) * s.FPS) + 1, true); };
    if (s.scrub) {
      s.scrub.oninput = function () { s.want = false; s.pauseAll(); s.seek(+s.scrub.value, false); };
      s.scrub.onchange = function () { s.want = false; s.pauseAll(); s.seek(+s.scrub.value, true); };
    }

    s.setBoxes = function (b) {
      if (!s.bx) return;
      var t = s.master.currentTime, pl = s.playing;
      s.bx.classList.toggle('on', b);
      s.bx.innerHTML = b ? '&#9634; boxes on' : '&#9634; boxes off';
      [].slice.call(s.unit.querySelectorAll('.vpair')).forEach(function (p) {
        var cur = p.querySelector('video[data-role=v]');
        var alt = p.querySelector('video[data-role=valt]');
        if (!cur || !alt || cur.dataset.kind === (b ? 'boxed' : 'plain')) return;
        attachVid(alt);
        var done = false;
        var swap = function () {
          if (done) return;
          done = true;
          alt.setAttribute('data-role', 'v');
          cur.setAttribute('data-role', 'valt');
          cur.pause();
          hookVideo(alt);
          s.vids = [].slice.call(s.unit.querySelectorAll('video[data-role=v]'));
          s.master = s.vids[0];
          if (pl) alt.play().catch(function () {});
        };
        if (alt.readyState >= 2 && Math.abs(alt.currentTime - t) < 0.05) { swap(); return; }
        alt.addEventListener('seeked', swap, { once: true });
        setTimeout(swap, 800);
        try { alt.currentTime = t; } catch (e) { swap(); }
      });
    };

    if (s.bx) s.bx.onclick = function () { s.setBoxes(!s.bx.classList.contains('on')); };

    s.tick = function (now) {
      if (!s.playing) return;
      if (!s.isShown() || document.hidden) { s.pauseAll(); return; }
      if (s.master.readyState < 2) return;
      var m = s.master.currentTime;
      s.readout(m * s.FPS);
      if (now - s.lastSync < 200) return;
      s.lastSync = now;
      s.vids.forEach(function (v) {
        if (v === s.master) return;
        if (v.readyState < 2 || v.seeking) return;
        if (v.paused) { v.play().catch(function () {}); }
        var tt = clampTime(v, m);
        var diff = tt - v.currentTime;
        var absDiff = Math.abs(diff);
        if (absDiff > 0.65) {
          /* Large jump (e.g. loop wraparound): hard seek once */
          v.playbackRate = 1;
          try { v.currentTime = tt; } catch (e) {}
        } else if (absDiff > 0.05) {
          /* Smooth playbackRate catch-up: never flushes decoder or stalls on keyframes */
          var nudge = Math.min(0.08, absDiff * 0.25);
          v.playbackRate = diff > 0 ? (1 + nudge) : (1 - nudge);
        } else if (v.playbackRate !== 1) {
          v.playbackRate = 1;
        }
      });
    };
  }

  [].slice.call(document.querySelectorAll('.scrubunit')).forEach(function (u) {
    var o = new ScrubUnit(u);
    if (o.vids) units.push(o);
  });

  function refreshAllUnits() {
    var H = window.innerHeight;
    var mid = H * 0.5;
    var best = null;
    var bestDist = 1e9;
    units.forEach(function (u) {
      if (!u.isShown()) {
        u.visible = false;
        u.near = false;
        u.active = false;
        return;
      }
      var r = u.unit.getBoundingClientRect();
      u.visible = r.bottom > 40 && r.top < H - 40;
      u.near = r.bottom > -1600 && r.top < H + 1600;
      if (u.visible && u.want) {
        var cy = (Math.max(r.top, 0) + Math.min(r.bottom, H)) * 0.5;
        var d = Math.abs(cy - mid);
        if (d < bestDist) { bestDist = d; best = u; }
      }
    });
    units.forEach(function (u) {
      u.active = (u === best);
      u.go();
    });
  }

  var scrollTimer = null;
  function scheduleRefresh() {
    if (scrollTimer) return;
    scrollTimer = setTimeout(function () {
      scrollTimer = null;
      refreshAllUnits();
    }, 100);
  }
  window.addEventListener('scroll', scheduleRefresh, { passive: true });
  window.addEventListener('resize', scheduleRefresh, { passive: true });
  document.addEventListener('visibilitychange', refreshAllUnits);

  function loop(now) {
    if (!document.hidden) {
      units.forEach(function (u) { u.tick(now); });
    }
    requestAnimationFrame(loop);
  }

  var ioVis = new IntersectionObserver(scheduleRefresh, { rootMargin: '80px 0px' });
  var ioNear = new IntersectionObserver(scheduleRefresh, { rootMargin: '1600px 0px' });

  units.forEach(function (u) {
    u.readout(0);
    ioVis.observe(u.unit);
    ioNear.observe(u.unit);
  });
  refreshAllUnits();
  requestAnimationFrame(loop);

  /* --- 2. Inner Card Tabs (1p..6p, angles, directions) --- */
  document.querySelectorAll('.tabs button').forEach(function (b) {
    b.addEventListener('click', function () {
      var card = b.closest('.card');
      if (!card) return;
      card.querySelectorAll('.tabs button').forEach(function (x) { x.classList.toggle('on', x === b); });
      card.querySelectorAll('.pane').forEach(function (p) { p.classList.toggle('on', p.dataset.k === b.dataset.k); });
      setTimeout(refreshAllUnits, 25);
    });
  });

  document.querySelectorAll('.card').forEach(function (c) {
    var side = [].slice.call(c.querySelectorAll('.side .cell'));
    function dim(k) {
      var m = /^(\d+)p_/.exec(k || '');
      if (!m) return;
      var n = +m[1];
      side.forEach(function (x, i) { x.style.opacity = i < n ? '' : '0.2'; });
    }
    c.querySelectorAll('.tabs button').forEach(function (b) {
      b.addEventListener('click', function () { dim(b.dataset.k); });
    });
    var on = c.querySelector('.tabs button.on');
    if (on) dim(on.dataset.k);
  });

  /* --- 3. Nested Tab & Arrow-Carousel Switchers (.tab-group / .carousel-group) --- */
  document.querySelectorAll('.tab-group').forEach(function (group) {
    var bar = group.querySelector(':scope > .tab-bar, :scope > .ex-bar');
    if (!bar) return;
    var btns = [].slice.call(bar.querySelectorAll('button[data-tab]'));
    var panels = [].slice.call(group.querySelectorAll(':scope > .tab-panel'));
    btns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.dataset.tab;
        btns.forEach(function (b) { b.classList.toggle('on', b === btn); });
        panels.forEach(function (p) { p.classList.toggle('on', p.dataset.panel === key); });
        setTimeout(refreshAllUnits, 25);
      });
    });
    group.querySelectorAll('[data-switch-tab]').forEach(function (link) {
      link.addEventListener('click', function (e) {
        var targetBtn = bar.querySelector('button[data-tab="' + link.dataset.switchTab + '"]');
        if (targetBtn) {
          e.preventDefault();
          targetBtn.click();
        }
      });
    });
  });

  document.querySelectorAll('.carousel-group').forEach(function (group) {
    var stage = group.querySelector(':scope > .carousel-stage');
    if (!stage) return;
    var panels = [].slice.call(stage.querySelectorAll(':scope > .tab-panel'));
    var prevBtn = group.querySelector(':scope > button[data-dir="prev"]');
    var nextBtn = group.querySelector(':scope > button[data-dir="next"]');
    if (!panels.length) return;
    var idx = 0;

    function show(newIdx) {
      idx = ((newIdx % panels.length) + panels.length) % panels.length;
      panels.forEach(function (p, i) { p.classList.toggle('on', i === idx); });
      setTimeout(refreshAllUnits, 25);
    }

    if (prevBtn) prevBtn.addEventListener('click', function () { show(idx - 1); });
    if (nextBtn) nextBtn.addEventListener('click', function () { show(idx + 1); });
  });

  /* --- 4. 24 FPS Bounding-Box Canvas Overlays --- */
  (function () {
    var C = ['#e53935', '#43a047', '#1e88e5', '#fdd835', '#8e24aa', '#00acc1'];
    var FPS = 24;
    var cs = [].slice.call(document.querySelectorAll('canvas.bxc'));

    function init(c, btn) {
      c._d = JSON.parse(c.getAttribute('data-bx'));
      c._v = c.previousElementSibling;
      var u = c.closest('.scrubunit');
      c._b = btn || (u ? u.querySelector('[data-role=bx]') : null);
      c._f = -2; c._w = 0; c._h = 0; c._on = null;
      var v = c._v;
      if (v && v.requestVideoFrameCallback) {
        var hook = function () {
          if (v._hk) return;
          v._hk = 1;
          var cb = function (now, m) {
            if (!v._hk) return;
            v._mt = m.mediaTime;
            v.requestVideoFrameCallback(cb);
          };
          v.requestVideoFrameCallback(cb);
        };
        hook();
        if (!v._bxEvt) {
          v._bxEvt = 1;
          v.addEventListener('play', hook);
          v.addEventListener('seeked', function () { v._mt = null; });
        }
      }
    }

    cs.forEach(function (c) { init(c); });
    window.bxAdd = function (c, btn) { init(c, btn); cs.push(c); };
    window.bxDel = function (c) { var i = cs.indexOf(c); if (i >= 0) cs.splice(i, 1); };

    function draw() {
      if (!document.hidden) {
      var H = window.innerHeight;
      cs.forEach(function (c) {
        if (c.offsetParent === null) return;
        var v = c._v;
        if (!v || v.readyState < 1) return;
        var r = c.getBoundingClientRect();
        if (r.bottom < 0 || r.top > H || !r.width) return;
        var on = !c._b || c._b.classList.contains('on');
        var d = c._d;
        var n = d.b.length ? d.b[0].length : 1;
        var useMt = (!v.paused && v._mt != null && Math.abs(v._mt - v.currentTime) < 0.25);
        var t = useMt ? v._mt : (v.seeking ? null : v.currentTime);
        if (t == null) return;
        var f = Math.max(0, Math.min(n - 1, Math.floor(t * FPS + 0.05)));
        var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        var w = Math.round(r.width * dpr);
        var h = Math.round(r.height * dpr);
        if (w !== c._w || h !== c._h) { c.width = w; c.height = h; c._w = w; c._h = h; c._f = -2; }
        if (f === c._f && on === c._on) return;
        c._f = f; c._on = on;
        var g = c.getContext('2d');
        g.clearRect(0, 0, w, h);
        if (!on) return;
        var lw = Math.max(2, Math.round(w * 0.004));
        g.lineWidth = lw;
        d.c.forEach(function (k, i) {
          var b = d.b[i][f];
          if (!b) return;
          g.strokeStyle = C[k % C.length];
          g.strokeRect(
            b[0] * w / 1000 + lw / 2,
            b[1] * h / 1000 + lw / 2,
            Math.max(1, (b[2] - b[0]) * w / 1000 - lw),
            Math.max(1, (b[3] - b[1]) * h / 1000 - lw)
          );
        });
      });
      }
      requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
  })();

  /* --- 5. Hover Portrait Zoom --- */
  var zb = document.createElement('div');
  zb.id = 'zoom';
  zb.innerHTML = '<img alt="">';
  document.body.appendChild(zb);
  var zi = zb.firstChild;
  [].slice.call(document.querySelectorAll('.side img')).forEach(function (im) {
    im.addEventListener('mouseenter', function () {
      zi.src = im.src;
      zb.style.display = 'block';
      var r = im.getBoundingClientRect();
      var place = function () {
        var h = zb.offsetHeight;
        zb.style.left = Math.min(r.right + 14, window.innerWidth - zb.offsetWidth - 12) + 'px';
        zb.style.top = Math.max(8, Math.min(r.top + r.height / 2 - h / 2, window.innerHeight - h - 8)) + 'px';
      };
      if (zi.complete) place(); else zi.onload = place;
    });
    im.addEventListener('mouseleave', function () { zb.style.display = 'none'; });
  });

  /* --- 6. Native-Resolution Lightbox --- */
  (function () {
    var lb = document.createElement('div');
    lb.id = 'lb';
    lb.innerHTML = "<button class='x' aria-label='Close' title='Close (Esc)'>&times;</button><div class='lbh'></div><div class='lbb'></div><div class='lbh' style='color:#93a1a8'>Click outside or press Esc to close</div>";
    document.body.appendChild(lb);
    var hd = lb.querySelector('.lbh'), bd = lb.querySelector('.lbb'), cv = null, src = null;

    function close() {
      lb.classList.remove('on');
      if (cv && window.bxDel) window.bxDel(cv);
      cv = null;
      var v = bd.querySelector('video');
      if (v) { v.pause(); v.removeAttribute('src'); v.load(); }
      bd.innerHTML = '';
      (src || []).forEach(function (x) { x.play().catch(function () {}); });
      src = null;
    }

    lb.addEventListener('click', function (e) {
      if (e.target === lb || e.target.classList.contains('x')) close();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && lb.classList.contains('on')) close();
    });

    document.addEventListener('click', function (e) {
      var el = e.target;
      if (lb.contains(el)) return;
      var isV = el.tagName === 'VIDEO' && el.closest('.cell');
      var isI = el.tagName === 'IMG' && el.closest('.toprow, .side, .figure-card, .method-card');
      if (!isV && !isI) return;

      var cell = el.closest('.cell');
      var lab = cell ? ((cell.querySelector('.lbl') || {}).textContent || '') : (el.alt || 'Figure');
      bd.innerHTML = '';

      if (isI) {
        var im = document.createElement('img');
        im.src = el.src;
        bd.appendChild(im);
        im.onload = function () {
          hd.innerHTML = '<b>' + lab + '</b>';
        };
      } else {
        var u = el.closest('.scrubunit');
        var uVids = u ? [].slice.call(u.querySelectorAll('video[data-role=v]')) : [];
        src = uVids.filter(function (x) { return !x.paused; });
        var v = document.createElement('video');
        v.src = el.getAttribute('data-full-src') || el.currentSrc || el.src || el.getAttribute('data-src');
        v.muted = true; v.loop = true; v.playsInline = true; v.controls = true;
        var w = document.createElement('div');
        w.className = 'bxw';
        w.appendChild(v);
        bd.appendChild(w);
        var oc = el.parentNode.querySelector('canvas.bxc');
        if (oc) {
          cv = document.createElement('canvas');
          cv.className = 'bxc';
          cv.setAttribute('data-bx', oc.getAttribute('data-bx'));
          w.appendChild(cv);
          var bb = u ? u.querySelector('[data-role=bx]') : null;
          if (window.bxAdd) window.bxAdd(cv, bb);
        }
        v.addEventListener('loadedmetadata', function () {
          hd.innerHTML = '<b>' + lab + '</b>';
          try { v.currentTime = el.currentTime; } catch (_) {}
          v.play().catch(function () {});
        }, { once: true });
        uVids.forEach(function (x) { x.pause(); });
      }
      lb.classList.add('on');
      e.preventDefault();
      e.stopPropagation();
    }, true);
  })();

  /* --- 7. Copy BibTeX --- */
  var copyBtn = document.getElementById('copy-bibtex');
  if (copyBtn) {
    copyBtn.addEventListener('click', function () {
      var code = document.getElementById('bibtex-code');
      if (!code) return;
      navigator.clipboard.writeText(code.textContent.trim()).then(function () {
        copyBtn.textContent = 'Copied';
        copyBtn.classList.add('copied');
        setTimeout(function () {
          copyBtn.textContent = 'Copy BibTeX';
          copyBtn.classList.remove('copied');
        }, 1800);
      });
    });
  }

  /* --- 8. TOC Scroll-Spy --- */
  (function () {
    var tocLinks = [].slice.call(document.querySelectorAll('.floating-toc a'));
    if (!tocLinks.length) return;
    var targets = tocLinks.map(function (a) {
      var id = (a.getAttribute('href') || '').replace(/^#/, '');
      return id ? document.getElementById(id) : null;
    }).filter(Boolean);

    var spy = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var href = '#' + entry.target.id;
        tocLinks.forEach(function (a) { a.classList.toggle('active', a.getAttribute('href') === href); });
      });
    }, { rootMargin: '-22% 0px -68% 0px' });

    targets.forEach(function (t) { spy.observe(t); });
  })();

  /* --- 9. Floating Podcast Mini-Player --- */
  (function () {
    var toggleBtn = document.getElementById('podcast-toggle');
    var bar = document.getElementById('podcast-bar');
    var audio = document.getElementById('podcast-audio');
    var closeBtn = document.getElementById('podcast-close');
    if (!toggleBtn || !bar || !audio) return;

    function openPlayer() {
      var ds = audio.getAttribute('data-src');
      if (ds && !audio.getAttribute('src')) {
        audio.setAttribute('src', ds);
        audio.load();
      }
      bar.classList.add('on');
      bar.setAttribute('aria-hidden', 'false');
      toggleBtn.classList.add('active-pill');
      toggleBtn.setAttribute('aria-expanded', 'true');
      audio.play().catch(function () {});
    }

    function closePlayer() {
      audio.pause();
      bar.classList.remove('on');
      bar.setAttribute('aria-hidden', 'true');
      toggleBtn.classList.remove('active-pill');
      toggleBtn.setAttribute('aria-expanded', 'false');
    }

    toggleBtn.addEventListener('click', function () {
      if (bar.classList.contains('on')) closePlayer();
      else openPlayer();
    });
    if (closeBtn) closeBtn.addEventListener('click', closePlayer);
  })();

  /* --- 10. Teaser Unmute Narration Pill --- */
  (function () {
    var vid = document.getElementById('teaser-video');
    var btn = document.getElementById('teaser-unmute');
    if (!vid || !btn) return;

    function sync() {
      btn.classList.toggle('hidden', !vid.muted && vid.volume > 0);
    }

    btn.addEventListener('click', function () {
      vid.muted = false;
      if (vid.volume === 0) vid.volume = 1;
      vid.play().catch(function () {});
      sync();
    });

    vid.addEventListener('volumechange', sync);
    sync();
  })();
})();
