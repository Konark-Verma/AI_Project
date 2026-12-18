/**
 * Meridian — Interactive Landing Page Controller
 * Pure Vanilla JS powering the 3D Fibonacci-sphere stipple orb, stippled horizon,
 * interactive budget/transport estimators, vignette replay, carousel, FAQ, and auth/saved trips.
 */
(function () {
  'use strict';

  const THEME_KEY = 'tp_landing_theme';
  const prefersReducedMotion = () =>
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const root = document.getElementById('sol-root');
  if (!root) return;

  /* --------------------------------------------------------------------------
     1. Theme Persistence & Nav State
     -------------------------------------------------------------------------- */
  let currentTheme = 'light';
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') {
      currentTheme = saved;
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      currentTheme = 'dark';
    }
  } catch (_) {
    // Ignore storage read restrictions
  }

  function applyTheme(theme) {
    currentTheme = theme === 'dark' ? 'dark' : 'light';
    if (currentTheme === 'dark') {
      root.setAttribute('data-theme', 'dark');
    } else {
      root.removeAttribute('data-theme');
    }
    try {
      localStorage.setItem(THEME_KEY, currentTheme);
    } catch (_) {
      // Ignore storage write restrictions
    }

    const themeBtn = document.getElementById('theme-toggle');
    if (themeBtn) {
      const nextLabel = currentTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
      themeBtn.setAttribute('aria-label', nextLabel);
      themeBtn.setAttribute('title', nextLabel);
      const sun = themeBtn.querySelector('.icon-sun');
      const moon = themeBtn.querySelector('.icon-moon');
      if (sun && moon) {
        sun.style.display = currentTheme === 'dark' ? 'block' : 'none';
        moon.style.display = currentTheme === 'dark' ? 'none' : 'block';
      }
    }
    document.dispatchEvent(new CustomEvent('tp:themechange', { detail: { theme: currentTheme } }));
  }

  applyTheme(currentTheme);

  const themeToggleBtn = document.getElementById('theme-toggle');
  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
      applyTheme(currentTheme === 'dark' ? 'light' : 'dark');
    });
  }

  // Sticky Nav Shadow on Scroll
  const topNav = document.getElementById('sol-nav');
  function syncNavScroll() {
    if (!topNav) return;
    if (window.scrollY > 8) {
      topNav.setAttribute('data-stuck', '1');
    } else {
      topNav.removeAttribute('data-stuck');
    }
  }
  window.addEventListener('scroll', syncNavScroll, { passive: true });
  syncNavScroll();

  // Mobile Sheet Drawer
  const burgerBtn = document.getElementById('nav-burger');
  const mobileSheet = document.getElementById('mobile-sheet');
  const sheetCloseBtn = document.getElementById('sheet-close');

  function openSheet() {
    if (!mobileSheet) return;
    mobileSheet.hidden = false;
    document.body.style.overflow = 'hidden';
    if (burgerBtn) burgerBtn.setAttribute('aria-expanded', 'true');
    if (sheetCloseBtn) sheetCloseBtn.focus();
  }

  function closeSheet(restoreFocus) {
    if (!mobileSheet || mobileSheet.hidden) return;
    mobileSheet.hidden = true;
    document.body.style.overflow = '';
    if (burgerBtn) burgerBtn.setAttribute('aria-expanded', 'false');
    if (restoreFocus && burgerBtn) burgerBtn.focus();
  }

  if (burgerBtn) burgerBtn.addEventListener('click', openSheet);
  if (sheetCloseBtn) sheetCloseBtn.addEventListener('click', () => closeSheet(true));
  if (mobileSheet) {
    mobileSheet.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => closeSheet(false));
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !mobileSheet.hidden) closeSheet(true);
    });
  }

  /* --------------------------------------------------------------------------
     2. Canvas Helpers & Interactive 3D Stipple Orb
     -------------------------------------------------------------------------- */
  function sizeCanvas(canvas, ctx, w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w, h };
  }

  function fibSphere(count) {
    const pts = [];
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i++) {
      const y = 1 - ((2 * i + 1) / count);
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = golden * i;
      pts.push({
        x: Math.cos(theta) * r,
        y,
        z: Math.sin(theta) * r
      });
    }
    return pts;
  }

  function makeBuckets(count, rgb, minAlpha, maxAlpha) {
    const out = [];
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const a = minAlpha + t * (maxAlpha - minAlpha);
      out.push(`rgba(${rgb},${a.toFixed(3)})`);
    }
    return out;
  }

  // Real world continent outlines (lon, lat pairs) from design-taste-frontend dotted-globe
  const WORLD_LAND = [
    // North America
    [-168,65.6,-163,69.5,-156,71.3,-148,70.3,-141,69.6,-135,69.5,-128,70.3,-121,69.3,-115,68,-108,68.2,-98,67.8,-94.5,71.8,-90,69,-84,69.8,-81.5,67,-86,66.4,-87.5,64.5,-90.6,63.4,-92,62.8,-94.1,61.1,-94.2,58.8,-92.3,57,-88.5,56.3,-85,55.2,-82.3,55.1,-82.2,52.9,-80.5,51.3,-79,51.6,-79,54.8,-77.8,55.3,-78.1,58.5,-77.9,62.4,-73,62.2,-70,61,-69.5,58.8,-68.4,58.1,-64.5,60.3,-61.5,56.5,-57.3,54.3,-55.7,52.1,-60,50.2,-66.5,50.2,-69,48.6,-66,49.1,-64.3,48.8,-64.8,47.6,-64.6,46.2,-61,45.6,-60,46.2,-61,45.1,-65.7,43.5,-66.8,44.8,-70.2,43.7,-70.6,42.6,-70,41.7,-71.5,41.4,-74,40.5,-74.1,39.2,-75.05,38.5,-76,36.9,-75.5,35.25,-77.9,33.9,-79.8,32.6,-81.4,30.3,-80.6,28.4,-80.1,26.8,-81.1,25.1,-81.8,26.5,-82.8,28.5,-84.3,30,-86.5,30.4,-89.6,30.2,-89.4,29,-91.5,29.5,-94,29.6,-97.2,27.6,-97.5,25,-97.7,22,-96.1,19.2,-94.5,18.2,-91.8,18.6,-90.4,20.9,-89.7,21.3,-86.8,21.2,-87.7,18.5,-88.3,16,-86.8,15.8,-83.2,15,-83.7,11,-82.3,9.3,-79.9,9.4,-77.2,8.6,-77.6,7,-78.3,8.2,-79.5,8.9,-80.3,7.4,-81.5,7.8,-83.5,8.4,-85.8,10,-87.6,13,-91.4,13.9,-94.8,16.2,-96.5,15.7,-99.9,16.85,-105.2,20.6,-106.4,23.2,-108.9,25.5,-110.9,27.9,-111.9,28.8,-114.7,31.7,-113,29,-111.3,26,-109.9,23,-112,24.8,-114.1,27.4,-115.3,29.7,-117.1,32.5,-118.4,34,-120.6,34.6,-121.9,36.6,-122.5,37.8,-123.8,39.8,-124.2,41.9,-124,46.2,-124.7,48.4,-123.2,49,-125,50,-127.5,50.8,-128.5,52.5,-130.4,54.5,-133,57,-136.5,58.3,-139.7,59.6,-144,60,-147,60.8,-149.5,59.8,-151.8,59.3,-154,58.5,-157,56.8,-162,55.3,-163.5,54.8,-161,56.5,-157.5,58.5,-161.8,58.6,-164.6,60.8,-165.3,62.5,-163.5,63.4,-161,64.2,-166.3,64.6],
    // Greenland & Arctic Islands
    [-73,78,-60,82,-30,83.5,-12,81.5,-18,77,-20,72,-22,70,-32,68,-40,65,-43,60,-49,61,-52,64,-54,67,-54,70,-58,75.5,-66,76],
    [-88.5,73.5,-80,73.7,-71,71,-66.5,68.5,-61.8,66.7,-63.5,64.5,-65,62.5,-71,62.8,-74,64.4,-77.5,65.2,-73,68,-79,70,-84,70,-88,71.5],
    [-117.5,69,-105,68.8,-101.5,70,-105,73.3,-112,73.3,-118.5,72.5,-119,71.3],
    [-125.5,72,-122,74.4,-116,73.2,-116,71.8,-122,71],
    [-90,76.5,-78,76.2,-62,82,-70,83,-88,81.5,-95,79],
    [-92,74.6,-80,74.5,-80.5,76.3,-92,76.3],
    [-87,64.3,-81,64.5,-80.3,63.6,-84,62.2,-86.5,63.3],
    [-59.3,47.6,-55.5,51.6,-53,49.5,-52.7,47.5,-53.5,46.6,-56,47.6],
    [-85,21.8,-80,23.2,-77,21.7,-74.2,20.2,-77.7,19.9,-80,21.6,-83,22],
    [-74.4,19.8,-72.7,19.9,-68.4,18.6,-70,18.2,-74.4,18.3],
    // South America
    [-77.4,8.6,-75.5,10.6,-74.2,11.3,-71.6,12.4,-71,11,-68,10.5,-64,10.6,-62,10.7,-60.8,8.6,-57.5,6.2,-54,5.8,-52,4.8,-51,3.5,-50,1.8,-49.8,0.2,-48.4,-1.3,-44.5,-2.4,-41,-2.9,-38.5,-3.7,-35.2,-5.4,-34.8,-7.5,-35.4,-9.4,-37.2,-11.3,-38.5,-13,-39,-15.5,-39.3,-17.8,-40.4,-20.3,-41.2,-22.3,-43.2,-23,-45,-23.7,-48.5,-26.5,-48.6,-28.5,-50.5,-30.9,-52.2,-32.2,-53.4,-33.7,-55,-34.9,-56.2,-34.9,-58.4,-34.6,-57.2,-35.9,-56.7,-36.4,-57.5,-38.2,-62.3,-38.8,-62.3,-40.3,-65,-41,-63.8,-42.5,-65.1,-43.5,-67.5,-45.9,-65.9,-47.2,-68,-50.1,-69.2,-51.6,-68.4,-52.4,-68.5,-53.3,-65.3,-54.8,-67.3,-55.5,-70.5,-55.2,-73.5,-53,-75,-50.5,-75.6,-46.8,-73.8,-42,-73.6,-37.2,-71.6,-33,-71.5,-29.9,-70.4,-23.6,-70.3,-18.5,-71.4,-17.6,-75.2,-15.3,-76.3,-13.4,-77.2,-12,-79,-8,-81.3,-5.1,-80.4,-3.4,-80.9,-2.2,-80.1,0,-79,1.5,-78.4,2.5,-77.3,4,-77.4,6.5,-77.9,7.2],
    // Eurasia + India + Europe
    [-9,37,-9.5,39,-8.9,42,-9.3,43,-8,43.7,-2,43.4,-1.5,46,-2.5,47.3,-4.7,48.4,-1.5,48.7,-1.6,49.7,1.5,50,4,51.5,5,53,8.5,53.8,8.1,56.6,10.5,57.7,10.5,56,10,54.6,11,54,14,54,18,54.8,21,55,21,56.8,23.5,59.3,29.8,59.9,25,60.3,22,60.3,21.5,61.5,25.3,65.5,22,65.7,19,63.5,17.5,62,17.5,60.6,18.8,59.3,16.5,57,16,56,13,55.4,12.5,56.5,11.5,58.3,10.5,59.2,8,58,5.5,59,5,61,7,63,12,65.5,14.5,68,19,70,25.7,71.1,31,70.3,33,69.3,41,67.5,41,66.2,34.5,66.5,35,64.5,37.5,64,40.5,64.5,44,66.2,44,68.5,53,68.5,58,68.5,60,69.8,66,69,68,68.5,66.5,71,69,73.2,72.5,72,72,69,75,68.5,77,72.5,80,73.5,86,74,87,75,95,76,104,77.7,113,74,118,73,126,72.5,130,71,140,72.5,150,71.5,160,70,170,70,180,68.5,190.3,66,186,64.5,182,65,178.5,64.5,180,62.5,174,61.8,170,60,164,59.8,163,58,163.5,56,162,54.5,156.5,51,155.5,55,156,57.5,160,61,156,61.6,151,59.2,143,59.3,137,54,141,52.5,140,48.5,135.5,43.5,132,43,129.5,41,129.4,36,129,35.1,126.5,34.5,126.1,36.8,125,38,124.4,39.9,121.6,38.9,122,40.6,119.6,39.9,117.7,39,118.9,37.7,120.8,37.8,122.6,37.4,120.4,36.1,119.4,34.7,120.9,32.6,121.9,31.4,121.6,29.8,121.5,28.5,119.5,25.5,117,23.5,114,22.3,110.5,21.2,110,20.3,109.6,21.5,108.5,21.6,106.5,20.2,105.8,19,106.5,17.5,108.8,15.5,109.3,12,107,10.5,104.8,8.6,105,10.4,103.5,10.6,102.3,12.2,100.9,12.7,100.3,13.4,99.2,10.5,99.3,9.1,100.6,7.2,102.2,6.1,103.3,3.8,104.2,1.4,102.2,2.2,101.4,3,100.3,5.4,98.3,7.9,98.6,10,98.1,13,97.6,16.5,95,15.8,94.2,16,94.3,18.5,92.9,20.1,91.8,22.3,90.5,21.9,88.8,21.6,86.9,20.6,85.8,19.8,83.3,17.7,81.2,16.2,80.3,13.1,79.9,10.3,77.5,8.1,76.3,10,74.8,12.9,73.8,15.5,72.8,19,72.8,20.4,72.6,22.2,70,20.8,69,22.3,70,22.9,68.6,23.5,67,24.8,64.6,25.2,62.3,25.1,60.6,25.3,57.8,25.6,56.3,27.1,54.9,26.6,50.8,28.9,48.5,29.9,48,29.4,50.1,26.4,51.2,26.1,51.6,25.3,51,24.6,54.4,24.5,55.3,25.3,56.3,26.4,56.4,25.1,58.6,23.6,59.8,22.5,58.8,20.4,57.7,19.6,54.1,17,49.1,14.5,45,12.8,43.4,12.6,42.9,14.8,42.6,16.9,39.2,21.5,38.1,24.1,35.7,27.4,35,29.5,34.3,31.4,34.8,32.1,35.5,33.9,35.8,35.5,36.2,36.6,34.6,36.8,30.7,36.9,28.2,36.8,27.4,37,26.8,38.4,26.4,40.1,26.2,40.5,25.9,40.8,24.4,40.9,22.9,40.6,23.8,40,22.9,39.4,24.2,38.4,23.7,37.9,23.1,36.4,22.5,36.4,21.7,36.8,21.7,38.2,20.7,39,20,39.9,19.4,40.5,19.4,41.3,19.1,42.1,18.1,42.6,16.4,43.5,15.2,44.1,14.4,45.3,13.8,45.6,12.3,45.4,12.3,44.4,13.5,43.6,14.2,42.5,16.2,41.9,16.9,41.1,17.9,40.6,18.4,39.8,17.2,40.4,17.1,39.1,15.65,38.1,16,39.4,14.8,40.6,14.3,40.8,13.6,41.2,12.6,41.4,11.8,42.1,10.5,42.9,10.3,43.5,9.8,44.1,8.9,44.4,7.3,43.7,5.9,43.1,5.4,43.3,3.9,43.5,3,42.7,3.3,42.3,2.2,41.4,0.9,40.7,-0.3,39.5,0.2,38.7,-0.5,38.3,-1,37.6,-2.2,36.7,-4.4,36.7,-5.4,36.1,-5.6,36,-6.3,36.5,-7,37.2,-7.9,37],
    [-5.7,50.1,-3.5,50.3,-1.2,50.7,1.4,51.2,1.7,52.7,0.3,53.4,-0.1,54.1,-1.3,54.9,-1.6,55.6,-2.1,57.1,-1.8,57.6,-3.4,57.7,-3,58.6,-5,58.6,-5.7,57.6,-5.7,56.5,-5.5,55.4,-4.9,54.7,-3.4,54.9,-3.2,54.1,-3,53.3,-4.6,53.3,-4.2,52.3,-5.2,51.7,-3,51.5,-4.2,51.2],
    [-6.2,52.2,-6,53.3,-6.2,54,-5.6,54.6,-7.3,55.3,-8.5,54.7,-10,54.2,-10,53.4,-9.4,52.6,-10.4,51.8,-9.5,51.5,-8.2,51.8],
    [-22,64,-24,65.5,-22,66.4,-16,66.5,-13.6,65.2,-15,64.2,-18,63.4],
    [11,78.5,17,76.6,22,77.6,27,79.5,20,80.5,11,79.8],
    [52,71.5,57,70.6,61,73.5,68.5,76.5,66,77,59,76,54,74,51.5,72.2],
    [95,79,100,78.3,105,79,100,81],
    [12.4,38.1,15.6,38.3,15.3,37,15.1,36.7,14.3,37,12.5,37.6],
    [8.2,41,9.8,41.1,9.6,39.2,9,39,8.4,39,8.4,40.4],
    [8.6,41.6,9.2,41.4,9.6,42.3,9.4,43,8.6,42.4],
    [23.5,35.3,26.3,35.2,26.2,35,24,35],
    [32.3,35,34.6,35.6,34,34.95,32.5,34.7],
    // Japan, Taiwan, Philippines, Sri Lanka
    [130.2,31.2,131.4,31.4,131.7,32.5,132,33.2,132.5,32.9,133,32.7,134.2,33.3,134.7,34,135.8,33.5,136.9,34.5,138.2,34.6,138.8,34.6,139.8,35,140,34.9,140.9,35.7,140.9,36.9,141.5,38.3,142,39.5,141.4,41.4,140.3,41.2,140,40.4,139.8,39.9,139.8,38.9,139,37.9,138.2,37.1,137.3,37.5,136.7,36.8,136,35.7,135.2,35.7,133,35.6,132,35.3,131,34.5,130.9,34,130.4,33.6,129.6,33.3,129.8,32.7,130.2,32.2],
    [140,41.5,139.8,42.4,141.6,45.4,143.5,44.2,145.5,43.3,143.3,42,141.3,41.4],
    [142,46,143.5,46.5,143,49.5,143,54.3,142.2,54.3,141.8,51],
    [120.2,22.5,121.9,25,121.5,25.3,120.1,23.5,120.8,21.9],
    [108.6,19.2,110.5,20.1,111,19.6,109.5,18.2],
    [120,18.5,122.2,18.5,122,16.2,124,13.6,123.8,12.5,122,13.5,120.6,14.4,119.8,16.3],
    [122,10.5,124,12.3,125.5,11.3,124.5,9.9,123,9.5],
    [122,7,126.5,7.3,126.3,9.5,125.5,9.8,123.5,8.7],
    [79.8,9.8,81.8,7.5,81.4,6.2,80.1,6,79.8,7.8],
    // SE Asia, Australia, New Zealand
    [109.6,2,109,0,110,-2.8,111.6,-3.5,114.5,-4,116.5,-3.5,116,-1,117.5,0.5,117.8,2,119,5.2,117,7,116,6,115.4,5,113,3.2,111,1.8],
    [95.3,5.6,97.5,5.2,100.3,2.2,103.6,-0.9,106,-3.2,105.9,-5.8,104.5,-5.9,102.3,-4,100.4,-0.8,98.6,1.7],
    [105.2,-6.8,106.8,-6,110.4,-6.9,112.7,-6.9,114.4,-7.8,114.6,-8.7,111,-8.3,108.3,-7.8,106.4,-7.4],
    [119.5,-5.5,120.5,-1,119.8,0.8,121,1.2,125,1.5,123,-1,122,-3,121,-5.5],
    [131,-1.4,134,-0.8,135.5,-3.3,138,-1.6,141,-2.6,145.7,-4.9,147.5,-6,150,-10.4,147.6,-10.1,146,-8,143.5,-9,142.5,-9.3,141,-9.1,138.9,-8.1,137.8,-5.4,135,-4.4,132.8,-4.1,132,-2.8],
    [114.1,-21.8,116.8,-20.6,121,-19.5,122.2,-17.3,125,-14.5,127,-13.8,129.5,-15,130.4,-12.4,132.6,-11.5,135.8,-12.2,136.8,-12.3,135.5,-15,137.8,-16.5,140.8,-17.5,141.6,-12.6,142.5,-10.7,143.5,-14,145.4,-15,146,-18.5,149,-20.5,150.8,-22.6,153,-25.3,153.6,-28.6,152.9,-31.5,151.2,-33.9,150,-37.5,146.4,-39.1,144.5,-38.2,141,-38.1,139.6,-37.1,138.1,-35.6,137.6,-33.2,136,-34.9,134.1,-32.7,131,-31.5,126,-32.3,123.6,-33.9,118,-35.1,115,-34.3,115.7,-31.8,114.9,-29,113.4,-26.3],
    [144.6,-40.7,148.3,-40.9,148,-43.2,146,-43.6,145.2,-42.2],
    [172.7,-34.4,174.8,-36.9,178.5,-37.7,177,-39.5,175,-41.6,174.6,-41.3,173.8,-39.2,174.6,-36.5],
    [172.7,-40.5,174.3,-41.7,173,-43.8,171.2,-44.5,169,-46.6,166.5,-46,168.3,-44,170.8,-42.7],
    // Africa & Madagascar
    [-5.8,35.8,-2.9,35.3,-0.6,35.7,3,36.8,7.8,36.9,9.9,37.3,10.2,36.8,11.1,37.1,10.8,35.8,10.8,34.7,10.1,33.9,11.5,33.1,13.2,32.9,15.2,32.4,16.6,31.2,18.5,30.4,20.2,30.8,20.1,32.1,22.6,32.8,24,32.1,28.9,30.8,29.9,31.2,32.3,31.3,34.2,31.3,34.95,29.5,34.2,27.8,33.8,27.2,35.8,24,37.2,19.6,38.7,17.8,39.5,15.6,42.7,13,43.1,11.6,45,10.4,51.3,11.8,51.4,10.4,48.5,5.3,45.3,2,42.5,-0.6,40.9,-2.3,39.7,-4.1,39.3,-6.8,39.6,-8.4,40.5,-10.5,40.7,-14.5,39.9,-16.2,36.9,-17.9,34.8,-19.8,35.5,-22,35.5,-23.9,32.6,-26,32.1,-28.8,31,-29.9,27.9,-33,25.6,-34,22.1,-34.2,20,-34.8,18.4,-34.1,17.9,-32.8,16.5,-28.6,15.2,-26.6,14.5,-22.9,11.8,-17.3,12.1,-15.2,13.4,-12.6,13.2,-8.8,12.3,-6,11.9,-4.8,8.7,-0.6,9.4,0.4,9.7,4,8.5,4.6,6,4.3,3.4,6.4,1.2,6.1,-0.2,5.6,-4,5.3,-7.5,4.4,-10.8,6.3,-13.2,8.5,-13.7,9.5,-15.6,11.9,-16.6,13.4,-17.5,14.7,-16.5,16,-16,18.1,-17,20.8,-15.9,23.7,-14.5,26.1,-12.9,27.9,-9.6,30.4,-9.8,31.5,-9.2,32.3,-7.6,33.6,-6.8,34],
    [49.3,-12,50.5,-15.5,49.5,-17,48,-22,47.1,-24.9,45.2,-25.5,43.6,-23.5,44.2,-20,44.4,-16.2,47,-15.5,48,-13.5],
    // Antarctica
    [-180,-78,-160,-77,-150,-76,-130,-74,-110,-74,-100,-73,-80,-73,-70,-69,-62,-65,-57,-63.3,-60,-67,-62,-71,-61,-75,-45,-78,-35,-77,-20,-73,0,-70,20,-70,40,-69,60,-67,80,-66.5,100,-66,120,-66.5,140,-66.5,160,-70,170,-72,170,-77,180,-78,180,-90,-180,-90]
  ];
  const WORLD_LAKES = [
    [29.1,41.2,27.5,42.5,27.9,43.2,28.7,44.3,29.6,45.1,30.7,46.5,31.8,46.6,32.5,45.4,33.5,44.5,35.2,44.8,36.5,45.3,35.3,45.9,37,46.7,39.2,47.2,38.3,46.2,37.3,44.9,38.5,44.3,39.7,43.6,41.6,41.6,40.5,41,39.7,41,37.9,41.1,36.3,41.3,35.1,42,33.4,42,31.5,41.3],
    [47,44.5,47.5,45.8,49,46.5,51.9,47.1,53.1,46.6,53,45.2,51.2,44.6,52.8,42.2,53,40,53.9,38.9,53.9,37,51.5,36.7,49.9,37.4,48.9,38.4,49.9,40.4,48.3,42,47.5,43]
  ];
  const TRAVEL_HUBS = [
    [77.2, 28.6],   // 0: New Delhi, India
    [139.7, 35.7],  // 1: Tokyo, Japan
    [127.0, 37.6],  // 2: Seoul, South Korea
    [116.4, 39.9],  // 3: Beijing, China
    [100.5, 13.8],  // 4: Bangkok, Thailand
    [103.8, 1.35],  // 5: Singapore, Singapore
    [54.4, 24.5],   // 6: Abu Dhabi, UAE
    [-0.1, 51.5],   // 7: London, United Kingdom
    [2.35, 48.86],  // 8: Paris, France
    [13.4, 52.5],   // 9: Berlin, Germany
    [12.5, 41.9],   // 10: Rome, Italy
    [-3.7, 40.4],   // 11: Madrid, Spain
    [37.6, 55.8],   // 12: Moscow, Russia
    [31.2, 30.0],   // 13: Cairo, Egypt
    [36.8, -1.3],   // 14: Nairobi, Kenya
    [28.2, -25.7],  // 15: Pretoria, South Africa
    [-77.0, 38.9],  // 16: Washington, D.C., USA
    [-75.7, 45.4],  // 17: Ottawa, Canada
    [-47.9, -15.8], // 18: Brasília, Brazil
    [149.1, -35.3]  // 19: Canberra, Australia
  ];

  let cachedEarthSampler = null;
  function getEarthSampler() {
    if (cachedEarthSampler !== null) return cachedEarthSampler;
    cachedEarthSampler = false;
    try {
      const mw = 512, mh = 256;
      const offCanvas = document.createElement('canvas');
      offCanvas.width = mw;
      offCanvas.height = mh;
      const mctx = offCanvas.getContext('2d', { willReadFrequently: true });
      if (!mctx) return false;
      const sx = mw / 360, sy = mh / 180;
      const fillPoly = (poly, xOffset) => {
        mctx.beginPath();
        mctx.moveTo((poly[0] + 180 + xOffset) * sx, (90 - poly[1]) * sy);
        for (let i = 2; i < poly.length; i += 2) {
          mctx.lineTo((poly[i] + 180 + xOffset) * sx, (90 - poly[i + 1]) * sy);
        }
        mctx.closePath();
        mctx.fill();
      };
      mctx.fillStyle = '#fff';
      [-360, 0, 360].forEach((offset) => {
        WORLD_LAND.forEach((poly) => fillPoly(poly, offset));
      });
      mctx.globalCompositeOperation = 'destination-out';
      WORLD_LAKES.forEach((poly) => fillPoly(poly, 0));

      const data = mctx.getImageData(0, 0, mw, mh).data;
      const alpha = new Uint8Array(mw * mh);
      for (let i = 0; i < mw * mh; i++) alpha[i] = data[i * 4 + 3];

      cachedEarthSampler = (lon, lat) => {
        const u = ((lon + 180) / 360) * mw - 0.5;
        const v = ((90 - lat) / 180) * mh - 0.5;
        const u0 = Math.floor(u), v0 = Math.floor(v);
        const fu = u - u0, fv = v - v0;
        const at = (i, j) => alpha[Math.min(mh - 1, Math.max(0, j)) * mw + (((i % mw) + mw) % mw)];
        const top = at(u0, v0) + (at(u0 + 1, v0) - at(u0, v0)) * fu;
        const bot = at(u0, v0 + 1) + (at(u0 + 1, v0 + 1) - at(u0, v0 + 1)) * fu;
        return (top + (bot - top) * fv) / 255;
      };
    } catch (_) {
      cachedEarthSampler = false;
    }
    return cachedEarthSampler;
  }

  function lonLatToUnit(lon, lat) {
    const rad = Math.PI / 180;
    const p = lat * rad;
    const l = lon * rad;
    return {
      x: Math.cos(p) * Math.sin(l),
      y: Math.sin(p),
      z: Math.cos(p) * Math.cos(l)
    };
  }

  function initStippleOrb() {
    const wrap = document.getElementById('hero-orb');
    const canvas = document.getElementById('hero-orb-canvas');
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const sampler = getEarthSampler();
    const deg = Math.PI / 180;
    const points = fibSphere(4600).map((pt) => {
      let land = 0;
      if (sampler) {
        const lon = Math.atan2(pt.x, pt.z) / deg;
        const lat = Math.asin(Math.max(-1, Math.min(1, pt.y))) / deg;
        const raw = sampler(lon, lat);
        land = Math.min(1, Math.max(0, (raw - 0.25) / 0.5));
      }
      return { x: pt.x, y: pt.y, z: pt.z, land };
    });

    const hubs = TRAVEL_HUBS.map(([lon, lat]) => lonLatToUnit(lon, lat));
    const routePairs = [
      [0, 1],   // New Delhi -> Tokyo
      [0, 7],   // New Delhi -> London
      [0, 6],   // New Delhi -> Abu Dhabi
      [0, 5],   // New Delhi -> Singapore
      [1, 16],  // Tokyo -> Washington, D.C.
      [2, 4],   // Seoul -> Bangkok
      [3, 12],  // Beijing -> Moscow
      [5, 19],  // Singapore -> Canberra
      [6, 13],  // Abu Dhabi -> Cairo
      [7, 16],  // London -> Washington, D.C.
      [8, 10],  // Paris -> Rome
      [9, 11],  // Berlin -> Madrid
      [13, 14], // Cairo -> Nairobi
      [14, 15], // Nairobi -> Pretoria
      [16, 18], // Washington, D.C. -> Brasília
      [17, 7]   // Ottawa -> London
    ];

    const Lx = -0.45, Ly = 0.52, Lz = 0.72; // upper-left key light toward viewer
    let w = 0, h = 0;
    let rx = 0.28, ry = -1.24; // tilt North Pole toward viewer, center over Asia/India
    const baseSpin = 0.0026;
    let vx = 0, vy = baseSpin;
    let dragging = false;
    let lastX = 0, lastY = 0;
    let ptrX = -9999, ptrY = -9999;
    let ripple = 0;
    let arcClock = 0;
    let rafId = 0;
    let seaBuckets = [];
    let landBuckets = [];
    let accRgbStr = '26,165,154';

    function updatePalette() {
      if (currentTheme === 'dark') {
        const inkRgb = '241,241,238';
        accRgbStr = '45,212,191';
        seaBuckets = makeBuckets(10, inkRgb, 0.05, 0.22);
        landBuckets = makeBuckets(16, accRgbStr, 0.34, 0.98);
      } else {
        const inkRgb = '18,59,58';
        accRgbStr = '13,116,108';
        seaBuckets = makeBuckets(10, inkRgb, 0.14, 0.36);
        landBuckets = makeBuckets(16, accRgbStr, 0.58, 1.0);
      }
    }
    updatePalette();

    function resize() {
      const rect = wrap.getBoundingClientRect();
      const s = Math.max(220, Math.round(rect.width || 420));
      const sized = sizeCanvas(canvas, ctx, s, s);
      w = sized.w;
      h = sized.h;
    }
    resize();

    if (window.ResizeObserver) {
      const ro = new ResizeObserver(resize);
      ro.observe(wrap);
    } else {
      window.addEventListener('resize', resize);
    }

    function markTouched() {
      if (!wrap.hasAttribute('data-touched')) {
        wrap.setAttribute('data-touched', '1');
      }
    }

    wrap.addEventListener('pointerdown', (e) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      wrap.setPointerCapture(e.pointerId);
      markTouched();
    });

    wrap.addEventListener('pointermove', (e) => {
      const rect = wrap.getBoundingClientRect();
      ptrX = e.clientX - rect.left;
      ptrY = e.clientY - rect.top;
      if (dragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        vy = dx * 0.0065;
        vx = -dy * 0.0065;
        ry += vy;
        rx = Math.max(-0.9, Math.min(0.9, rx + vx));
      }
    });

    wrap.addEventListener('pointerup', (e) => {
      if (dragging) {
        dragging = false;
        try {
          wrap.releasePointerCapture(e.pointerId);
        } catch (_) {}
      }
    });

    wrap.addEventListener('pointerleave', () => {
      ptrX = -9999;
      ptrY = -9999;
      dragging = false;
    });

    wrap.addEventListener('click', () => {
      ripple = 1;
      markTouched();
    });

    wrap.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); vy -= 0.028; markTouched(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); vy += 0.028; markTouched(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); vx += 0.028; markTouched(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); vx -= 0.028; markTouched(); }
      else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); ripple = 1; markTouched(); }
    });

    function projectPoint(px, py, pz, cosX, sinX, cosY, sinY) {
      const x1 = px * cosY + pz * sinY;
      const z1 = -px * sinY + pz * cosY;
      const y2 = py * cosX - z1 * sinX;
      const z2 = py * sinX + z1 * cosX;
      return { x: x1, y: y2, z: z2 };
    }

    function drawFrame() {
      if (!w || !h) return;
      ctx.clearRect(0, 0, w, h);

      const cx = w * 0.5;
      const cy = h * 0.5;
      const R = Math.min(w, h) * 0.42;

      const cosX = Math.cos(rx), sinX = Math.sin(rx);
      const cosY = Math.cos(ry), sinY = Math.sin(ry);

      // Subtle globe silhouette sphere fill + rim (boosted contrast in light mode)
      const isDark = currentTheme === 'dark';
      const glow = ctx.createRadialGradient(cx - R * 0.28, cy - R * 0.3, R * 0.12, cx, cy, R);
      if (isDark) {
        glow.addColorStop(0, 'rgba(45,212,191,0.08)');
        glow.addColorStop(1, 'rgba(0,0,0,0)');
      } else {
        glow.addColorStop(0, 'rgba(13,116,108,0.09)');
        glow.addColorStop(0.75, 'rgba(18,59,58,0.05)');
        glow.addColorStop(1, 'rgba(18,59,58,0.03)');
      }
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fill();
      if (!isDark) {
        ctx.strokeStyle = 'rgba(18,59,58,0.16)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      const projected = [];
      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        const pr = projectPoint(p.x, p.y, p.z, cosX, sinX, cosY, sinY);
        if (pr.z < -0.25) continue;

        let scale = 1;
        if (ripple > 0.005) {
          scale += Math.sin((1 - ripple) * 9 + p.y * 4) * ripple * 0.045;
        }

        let sx = cx + pr.x * R * scale;
        let sy = cy - pr.y * R * scale; // North up

        // Pointer parting
        const dx = sx - ptrX;
        const dy = sy - ptrY;
        const dist2 = dx * dx + dy * dy;
        const pushRadius = 56;
        if (dist2 > 0.1 && dist2 < pushRadius * pushRadius) {
          const dist = Math.sqrt(dist2);
          const force = (1 - dist / pushRadius) * 11;
          sx += (dx / dist) * force;
          sy += (dy / dist) * force;
        }

        const light = Math.max(0, pr.x * Lx + pr.y * Ly + pr.z * Lz);
        const depth = (pr.z + 0.25) / 1.25;
        const val = Math.min(1, Math.max(0, depth * 0.65 + light * 0.5));
        const isLand = p.land > 0.35;
        const radius = isDark
          ? (isLand ? 0.85 + val * 1.05 : 0.48 + val * 0.40)
          : (isLand ? 1.00 + val * 1.15 : 0.62 + val * 0.44);

        projected.push({ sx, sy, z2: pr.z, val, isLand, radius });
      }

      projected.sort((a, b) => a.z2 - b.z2);

      for (let i = 0; i < projected.length; i++) {
        const pt = projected[i];
        if (pt.isLand) {
          const b = Math.min(landBuckets.length - 1, Math.floor(pt.val * landBuckets.length));
          ctx.fillStyle = landBuckets[b];
        } else {
          const b = Math.min(seaBuckets.length - 1, Math.floor(pt.val * seaBuckets.length));
          ctx.fillStyle = seaBuckets[b];
        }
        ctx.beginPath();
        ctx.arc(pt.sx, pt.sy, pt.radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Capital city dot markers + subtle halo on front hemisphere
      for (let i = 0; i < hubs.length; i++) {
        const hp = projectPoint(hubs[i].x, hubs[i].y, hubs[i].z, cosX, sinX, cosY, sinY);
        if (hp.z > 0.08) {
          const hx = cx + hp.x * R;
          const hy = cy - hp.y * R;
          const vis = Math.min(1, (hp.z - 0.08) * 3.0);
          ctx.fillStyle = `rgba(${accRgbStr},${(0.28 * vis).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(hx, hy, 4.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = currentTheme === 'dark' ? '#f8fafc' : '#123b3a';
          ctx.beginPath();
          ctx.arc(hx, hy, 2.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Cycle active flight arcs across globe
      const pairIdx = Math.floor(arcClock) % routePairs.length;
      const frac = arcClock - Math.floor(arcClock); // 0..1 progress
      const [aIdx, bIdx] = routePairs[pairIdx];
      const A = hubs[aIdx], B = hubs[bIdx];
      const steps = 28;
      const arcPts = [];
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        // Slerp-like normalized blend + altitude lift
        const bx = A.x * (1 - t) + B.x * t;
        const by = A.y * (1 - t) + B.y * t;
        const bz = A.z * (1 - t) + B.z * t;
        const len = Math.hypot(bx, by, bz) || 1;
        const alt = 1 + Math.sin(t * Math.PI) * 0.22;
        const pr = projectPoint((bx / len) * alt, (by / len) * alt, (bz / len) * alt, cosX, sinX, cosY, sinY);
        arcPts.push({ sx: cx + pr.x * R, sy: cy - pr.y * R, z: pr.z, t });
      }

      const startT = Math.max(0, frac * 1.4 - 0.45);
      const endT = Math.min(1, frac * 1.4);
      ctx.lineWidth = 1.8;
      ctx.lineCap = 'round';
      for (let s = 1; s < arcPts.length; s++) {
        const p0 = arcPts[s - 1], p1 = arcPts[s];
        if (p0.z < 0 && p1.z < 0) continue;
        if (p1.t < startT || p0.t > endT) continue;
        const vis = Math.min(1, Math.max(0, (Math.min(p0.z, p1.z) + 0.1) * 2.4));
        ctx.strokeStyle = `rgba(${accRgbStr},${(0.85 * vis).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(p0.sx, p0.sy);
        ctx.lineTo(p1.sx, p1.sy);
        ctx.stroke();
      }
    }

    function tick() {
      if (!dragging) {
        ry += vy;
        rx = Math.max(-0.9, Math.min(0.9, rx + vx));
        vy = vy * 0.96 + baseSpin * 0.04;
        vx *= 0.94;
      }
      if (ripple > 0) {
        ripple *= 0.91;
        if (ripple < 0.005) ripple = 0;
      }
      arcClock += 0.0065;
      drawFrame();
      if (!prefersReducedMotion()) {
        rafId = window.requestAnimationFrame(tick);
      }
    }

    document.addEventListener('tp:themechange', () => {
      updatePalette();
      if (prefersReducedMotion()) drawFrame();
    });

    if (prefersReducedMotion()) {
      arcClock = 0.55;
      drawFrame();
    } else {
      rafId = window.requestAnimationFrame(tick);
    }

    window.addEventListener('beforeunload', () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    });
  }

  /* --------------------------------------------------------------------------
     3. Footer Stippled Horizon Canvas
     -------------------------------------------------------------------------- */
  function initHorizon() {
    const wrap = document.getElementById('sol-horizon');
    const canvas = document.getElementById('footer-horizon-canvas');
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cols = 64;
    const rows = 16;
    const particles = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const u = (c + ((r % 2) * 0.5)) / cols;
        const v = r / (rows - 1);
        particles.push({
          u,
          v,
          phase: (c * 0.37 + r * 0.71) % (Math.PI * 2),
          accent: (c + r * 3) % 11 === 0
        });
      }
    }

    let w = 0, h = 0;
    let ptrX = -9999, ptrY = -9999;
    let t = 0;
    let rafId = 0;

    function resize() {
      const rect = wrap.getBoundingClientRect();
      const sized = sizeCanvas(canvas, ctx, Math.max(320, Math.round(rect.width)), Math.max(180, Math.round(rect.height)));
      w = sized.w;
      h = sized.h;
    }
    resize();

    if (window.ResizeObserver) {
      new ResizeObserver(resize).observe(wrap);
    } else {
      window.addEventListener('resize', resize);
    }

    wrap.addEventListener('pointermove', (e) => {
      const rect = wrap.getBoundingClientRect();
      ptrX = e.clientX - rect.left;
      ptrY = e.clientY - rect.top;
    });
    wrap.addEventListener('pointerleave', () => {
      ptrX = -9999;
      ptrY = -9999;
    });

    function draw() {
      if (!w || !h) return;
      ctx.clearRect(0, 0, w, h);
      const inkRgb = currentTheme === 'dark' ? '241,241,238' : '18,59,58';
      const accRgb = currentTheme === 'dark' ? '45,212,191' : '13,116,108';

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const wave = Math.sin(p.u * Math.PI * 2.5 + t * 0.9 + p.phase) * 10;
        let x = p.u * w;
        let y = (0.28 + p.v * 0.68) * h + wave * (1 - p.v * 0.5);

        const dx = x - ptrX;
        const dy = y - ptrY;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0.1 && d2 < 75 * 75) {
          const d = Math.sqrt(d2);
          const f = (1 - d / 75) * 16;
          x += (dx / d) * f;
          y += (dy / d) * f;
        }

        const alpha = (0.08 + p.v * 0.32).toFixed(3);
        ctx.fillStyle = p.accent ? `rgba(${accRgb},${Math.min(0.65, parseFloat(alpha) + 0.15)})` : `rgba(${inkRgb},${alpha})`;
        const r = 0.8 + p.v * 1.1;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function tick() {
      t += 0.016;
      draw();
      if (!prefersReducedMotion()) {
        rafId = window.requestAnimationFrame(tick);
      }
    }

    document.addEventListener('tp:themechange', () => {
      if (prefersReducedMotion()) draw();
    });

    if (prefersReducedMotion()) draw();
    else rafId = window.requestAnimationFrame(tick);

    window.addEventListener('beforeunload', () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    });
  }

  /* --------------------------------------------------------------------------
     4. Vignette Reveal & Replay + Carousel + CTA Glow + FAQ
     -------------------------------------------------------------------------- */
  function initVignettes() {
    const vigs = Array.from(document.querySelectorAll('.sol-vig'));
    if (!vigs.length) return;

    function replay(vig) {
      vig.removeAttribute('data-in');
      void vig.offsetWidth;
      vig.setAttribute('data-in', '1');
    }

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.setAttribute('data-in', '1');
            io.unobserve(entry.target);
          }
        });
      }, { threshold: 0.25 });
      vigs.forEach((v) => io.observe(v));
    } else {
      vigs.forEach((v) => v.setAttribute('data-in', '1'));
    }

    vigs.forEach((vig) => {
      vig.addEventListener('click', () => replay(vig));
      vig.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          replay(vig);
        }
      });
    });
  }

  function initCarousel() {
    const track = document.getElementById('stories-track');
    const prevBtn = document.getElementById('stories-prev');
    const nextBtn = document.getElementById('stories-next');
    if (!track || !prevBtn || !nextBtn) return;

    function syncArrows() {
      const maxScroll = track.scrollWidth - track.clientWidth - 4;
      prevBtn.disabled = track.scrollLeft <= 4;
      nextBtn.disabled = track.scrollLeft >= maxScroll;
    }

    function scrollByCard(dir) {
      const card = track.querySelector('.sol-story');
      const step = card ? card.getBoundingClientRect().width + 18 : 340;
      track.scrollBy({ left: dir * step, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }

    prevBtn.addEventListener('click', () => scrollByCard(-1));
    nextBtn.addEventListener('click', () => scrollByCard(1));
    track.addEventListener('scroll', syncArrows, { passive: true });
    window.addEventListener('resize', syncArrows);
    syncArrows();
  }

  function initCtaGlow() {
    const cta = document.getElementById('cta-band');
    if (!cta) return;
    cta.addEventListener('pointermove', (e) => {
      const rect = cta.getBoundingClientRect();
      cta.style.setProperty('--mx', `${(e.clientX - rect.left).toFixed(1)}px`);
      cta.style.setProperty('--my', `${(e.clientY - rect.top).toFixed(1)}px`);
      cta.style.setProperty('--glow', '1');
    });
    cta.addEventListener('pointerleave', () => {
      cta.style.setProperty('--glow', '0');
    });
  }

  function initFaq() {
    const buttons = Array.from(document.querySelectorAll('.sol-qa button'));
    buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const qa = btn.closest('.sol-qa');
        if (!qa) return;
        const isOpen = qa.hasAttribute('data-open');
        if (isOpen) {
          qa.removeAttribute('data-open');
          btn.setAttribute('aria-expanded', 'false');
        } else {
          qa.setAttribute('data-open', '1');
          btn.setAttribute('aria-expanded', 'true');
        }
      });
    });
  }

  /* --------------------------------------------------------------------------
     7. Auth Session UI + My Saved Trips (api.js integration)
     -------------------------------------------------------------------------- */
  function renderAuthAndTrips() {
    const navActions = document.getElementById('nav-auth-slot');
    const sheetActions = document.getElementById('sheet-auth-slot');
    const savedSection = document.getElementById('saved-trips-section');
    const savedGrid = document.getElementById('saved-trips-grid');
    const savedStatus = document.getElementById('saved-trips-status');

    const authed = typeof isAuthenticated === 'function' && isAuthenticated();
    const user = typeof getAuthUser === 'function' ? getAuthUser() : null;
    const displayName = user && (user.name || user.fullName || user.email);
    const safeName = displayName && typeof escapeHtml === 'function'
      ? escapeHtml(displayName)
      : 'Traveler';

    if (navActions) {
      if (authed) {
        navActions.innerHTML = `
          <span class="sol-user-chip" title="Signed in account">${safeName}</span>
          <a href="/search.html" class="sol-btn sol-pill">Plan Trip</a>
          <button type="button" id="nav-signout-btn" class="sol-btn sol-btn-ghost sol-pill">Sign Out</button>
        `;
      } else {
        navActions.innerHTML = `
          <a href="/login.html" class="sol-btn sol-btn-ghost sol-pill">Sign In</a>
          <a href="/search.html" class="sol-btn sol-pill">Plan Trip</a>
        `;
      }
    }

    if (sheetActions) {
      if (authed) {
        sheetActions.innerHTML = `
          <a href="/search.html" class="sol-btn">Plan a Trip</a>
          <button type="button" id="sheet-signout-btn" class="sol-btn sol-btn-ghost">Sign Out (${safeName})</button>
        `;
      } else {
        sheetActions.innerHTML = `
          <a href="/login.html" class="sol-btn sol-btn-ghost">Sign In / Register</a>
          <a href="/search.html" class="sol-btn">Plan a Trip</a>
        `;
      }
    }

    function handleSignOut() {
      if (typeof clearAuthSession === 'function') clearAuthSession();
      window.location.reload();
    }

    const navSignOut = document.getElementById('nav-signout-btn');
    const sheetSignOut = document.getElementById('sheet-signout-btn');
    if (navSignOut) navSignOut.addEventListener('click', handleSignOut);
    if (sheetSignOut) sheetSignOut.addEventListener('click', handleSignOut);

    if (!authed || !savedSection || !savedGrid || typeof apiFetch !== 'function') {
      if (savedSection) savedSection.hidden = true;
      return;
    }

    savedSection.hidden = false;
    if (savedStatus) savedStatus.textContent = 'Loading your saved itineraries...';

    apiFetch('/api/trips')
      .then((trips) => {
        if (!Array.isArray(trips) || trips.length === 0) {
          if (savedStatus) {
            savedStatus.textContent = 'No saved trips yet. Generate a route below or open Plan Trip.';
          }
          savedGrid.innerHTML = '';
          return;
        }

        if (savedStatus) {
          savedStatus.textContent = `${trips.length} saved ${trips.length === 1 ? 'itinerary' : 'itineraries'} in your MySQL history.`;
        }

        savedGrid.innerHTML = trips.map((trip) => {
          const id = Number(trip.id);
          const src = escapeHtml(trip.source || '');
          const dest = escapeHtml(trip.destination || '');
          const transport = escapeHtml(trip.transport || 'ML');
          const budget = Math.round(Number(trip.budget || 0)).toLocaleString('en-IN');
          const days = Number(trip.days || 1);
          const travelers = Number(trip.travelers || 1);
          const dist = Math.round(Number(trip.distanceKm || 0)).toLocaleString('en-IN');

          return `
            <article class="sol-trip-card" data-trip-id="${id}">
              <h3>${src} → ${dest}</h3>
              <p class="sol-trip-meta">${days} days · ${travelers} travelers · ₹${budget}</p>
              <p class="sol-trip-meta">${transport} · ${dist} km</p>
              <div class="sol-trip-actions">
                <a class="sol-btn" href="/result.html?tripId=${id}">View Plan</a>
                <button type="button" class="sol-btn sol-btn-danger" data-delete-trip="${id}">Delete</button>
              </div>
            </article>
          `;
        }).join('');

        savedGrid.querySelectorAll('[data-delete-trip]').forEach((delBtn) => {
          delBtn.addEventListener('click', async () => {
            const tripId = delBtn.getAttribute('data-delete-trip');
            if (!tripId) return;
            delBtn.disabled = true;
            delBtn.textContent = 'Deleting...';
            try {
              await apiFetch(`/api/trips/${tripId}`, { method: 'DELETE' });
              renderAuthAndTrips();
            } catch (err) {
              delBtn.disabled = false;
              delBtn.textContent = 'Delete';
              if (savedStatus) {
                savedStatus.textContent = err && err.message ? err.message : 'Unable to delete trip.';
              }
            }
          });
        });
      })
      .catch((err) => {
        if (savedStatus) {
          savedStatus.textContent = err && err.message ? err.message : 'Could not load saved trips.';
        }
      });
  }

  /* --------------------------------------------------------------------------
     Initialize Modules
     -------------------------------------------------------------------------- */
  initStippleOrb();
  initHorizon();
  initVignettes();
  initCarousel();
  initCtaGlow();
  initFaq();
  renderAuthAndTrips();
})();
