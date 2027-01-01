(function () {
  var cfg = window.ATLAS_HUB || { apps: [], tools: [], wipTools: [], games: [], version: "0.0.0" };
  var pendingItem = null;

  function setAppHeight() {
    var inner = window.innerHeight || document.documentElement.clientHeight || 0;
    var visual =
      window.visualViewport && window.visualViewport.height
        ? window.visualViewport.height
        : 0;
    // iPhone bazen ilk anda kısa visualViewport.height verir; koyu kabuk
    // yarıda kesilir, altı beyaz kalır. Ekrandan belirgin kısa ölçüyü kullanma.
    var h = Math.max(inner, visual);
    if (visual && inner && visual < inner - 120) h = inner;
    if (!h) return;
    document.documentElement.style.setProperty("--app-height", Math.round(h) + "px");
  }
  setAppHeight();
  window.addEventListener("resize", setAppHeight);
  window.addEventListener("pageshow", setAppHeight);
  window.addEventListener("orientationchange", function () {
    setTimeout(setAppHeight, 120);
    setTimeout(setAppHeight, 400);
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", setAppHeight);
  }
  setTimeout(setAppHeight, 250);
  setTimeout(setAppHeight, 900);

  var ver = document.getElementById("hub-ver");
  if (ver) ver.textContent = "v" + cfg.version;
  var apk = document.getElementById("apk-link");
  if (apk && cfg.apkReleaseUrl) apk.href = cfg.apkReleaseUrl;

  function isCapacitor() {
    return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  }

  function plugins() {
    return (window.Capacitor && window.Capacitor.Plugins) || {};
  }

  async function openUrl(url) {
    if (!url) return;
    try {
      if (isCapacitor() && plugins().Browser) {
        await plugins().Browser.open({ url: url });
        return;
      }
    } catch (_) {}
    // iPhone PWA: window.open sıkça engellenir; https adresleri aynı pencerede aç.
    if (isIos() && /^https?:/i.test(url)) {
      window.location.href = url;
      return;
    }
    window.open(url, "_blank", "noopener");
  }

  var INSTALL_KEY = "atlas_hub_installed_v1";
  var installedMap = loadInstalledMap();

  function loadInstalledMap() {
    try {
      var raw = localStorage.getItem(INSTALL_KEY);
      var parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function saveInstalledMap() {
    try {
      localStorage.setItem(INSTALL_KEY, JSON.stringify(installedMap));
    } catch (_) {}
  }

  function rememberInstalled(key, value) {
    if (!key) return;
    installedMap[key] = !!value;
    saveInstalledMap();
  }

  function knownInstalled(key) {
    return !!(key && installedMap[key]);
  }

  function hubAppsPlugin() {
    try {
      var C = window.Capacitor;
      if (!C || !isCapacitor()) return null;
      if (C.Plugins && C.Plugins.HubApps) return C.Plugins.HubApps;
      if (typeof C.registerPlugin === "function") return C.registerPlugin("HubApps");
    } catch (_) {}
    return null;
  }

  function allNativeItems() {
    var lists = [cfg.apps, cfg.tools, cfg.wipTools, cfg.games];
    var out = [];
    lists.forEach(function (list) {
      (list || []).forEach(function (item) {
        if (item && (item.packageId || item.iosScheme)) out.push(item);
      });
    });
    return out;
  }

  function uniquePackageIds() {
    var seen = {};
    var ids = [];
    allNativeItems().forEach(function (item) {
      if (item.packageId && !seen[item.packageId]) {
        seen[item.packageId] = true;
        ids.push(item.packageId);
      }
    });
    return ids;
  }

  // Capacitor AppLauncher Android: url = ham paket adı (ör. com.rideatlas.rideatlas).
  // "package:" öneki getPackageInfo’yu bozar → her zaman “kurulu değil” görünür.
  async function canLaunchPackage(packageId) {
    if (!packageId || !isCapacitor()) return false;
    var hubApps = hubAppsPlugin();
    if (hubApps && typeof hubApps.scan === "function") {
      try {
        var scanned = await hubApps.scan({ packages: [packageId] });
        var map = (scanned && scanned.installed) || {};
        var yes = !!map[packageId];
        rememberInstalled(packageId, yes);
        return yes;
      } catch (_) {}
    }
    if (!plugins().AppLauncher) return knownInstalled(packageId);
    try {
      var res = await plugins().AppLauncher.canOpenUrl({ url: packageId });
      var ok = !!(res && res.value);
      rememberInstalled(packageId, ok);
      return ok;
    } catch (_) {
      return knownInstalled(packageId);
    }
  }

  async function launchPackage(packageId) {
    if (!packageId) return false;
    var hubApps = hubAppsPlugin();
    if (hubApps && typeof hubApps.launch === "function") {
      try {
        var nativeRes = await hubApps.launch({ packageId: packageId });
        if (nativeRes && nativeRes.completed) {
          rememberInstalled(packageId, true);
          return true;
        }
      } catch (_) {}
    }
    // AppLauncher.openUrl paket adını tarayıcı URI’si gibi açabiliyor; yedek olarak kullanma.
    return false;
  }

  async function refreshInstalledApps() {
    if (isCapacitor()) {
      var ids = uniquePackageIds();
      var hubApps = hubAppsPlugin();
      if (hubApps && typeof hubApps.scan === "function" && ids.length) {
        try {
          var scanned = await hubApps.scan({ packages: ids });
          var map = (scanned && scanned.installed) || {};
          ids.forEach(function (id) {
            rememberInstalled(id, !!map[id]);
          });
          installedMap.hubVersion = cfg.version || "";
          installedMap.scannedAt = Date.now();
          saveInstalledMap();
          return;
        } catch (_) {}
      }
      for (var i = 0; i < ids.length; i++) {
        await canLaunchPackage(ids[i]);
      }
      installedMap.hubVersion = cfg.version || "";
      installedMap.scannedAt = Date.now();
      saveInstalledMap();
    }
  }

  function isAndroidBrowser() {
    return !isIos() && /Android/i.test(navigator.userAgent || "");
  }

  function launchAndroidIntent(item) {
    if (!item || !item.packageId) return false;
    var fallback = item.url || item.installUrl || "";
    var intent =
      "intent:#Intent;action=android.intent.action.MAIN;" +
      "category=android.intent.category.LAUNCHER;" +
      "package=" +
      item.packageId +
      ";" +
      (fallback ? "S.browser_fallback_url=" + encodeURIComponent(fallback) + ";" : "") +
      "end";
    window.location.href = intent;
    return true;
  }

  function showInstallModal(item, opts) {
    pendingItem = item;
    var modal = document.getElementById("install-modal");
    var title = document.getElementById("install-title");
    var body = document.getElementById("install-body");
    var installBtn = document.getElementById("btn-install");
    var webBtn = document.getElementById("btn-open-web");
    if (!modal || !item) return;
    opts = opts || {};
    title.textContent = opts.title || (item.name || "Uygulama") + " kurulu değil";
    body.textContent =
      opts.body ||
      "Bu uygulamayı Android’de çalıştırmak için önce kurmanız gerekiyor. Aşağıdan APK’yı indirip kurabilirsiniz.";
    installBtn.textContent = opts.installLabel || "Şuradan kur (APK)";
    installBtn.hidden = opts.hideInstall != null ? opts.hideInstall : !item.installUrl;
    webBtn.hidden = opts.hideWeb != null ? opts.hideWeb : !item.url;
    modal.hidden = false;
  }

  function hideInstallModal() {
    pendingItem = null;
    var modal = document.getElementById("install-modal");
    if (modal) modal.hidden = true;
  }

  function isIos() {
    var ua = navigator.userAgent || "";
    if (/iPad|iPhone|iPod/.test(ua)) return true;
    // iPadOS desktop UA
    return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  }

  function normalizeScheme(scheme) {
    if (!scheme) return "";
    var s = String(scheme).trim();
    if (!s) return "";
    if (s.indexOf(":") < 0) s += "://";
    // Safari often rejects bare "app://" as invalid; always include a path.
    if (/:\/\/\s*$/.test(s)) s += "open";
    return s;
  }

  /** iPhone Safari/PWA: user tap opens the custom scheme. If the app is
   *  installed, Hub remembers it and next time opens the app again.
   *  Hidden iframe often never leaves Safari, so installed apps fell back
   *  to the website. */
  function launchIosNative(item) {
    var scheme = normalizeScheme(item.iosScheme);
    if (!scheme) return false;
    var fallback = item.url || item.iosInstallUrl;
    var key = item.id || item.iosScheme;
    var left = false;
    function markLeft() {
      left = true;
      rememberInstalled(key, true);
    }
    document.addEventListener("visibilitychange", markLeft);
    window.addEventListener("pagehide", markLeft);
    try {
      var a = document.createElement("a");
      a.href = scheme;
      a.rel = "noopener";
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        try {
          if (a.parentNode) a.parentNode.removeChild(a);
        } catch (_) {}
      }, 1500);
    } catch (_) {
      try {
        window.location.href = scheme;
      } catch (__) {}
    }
    setTimeout(function () {
      document.removeEventListener("visibilitychange", markLeft);
      window.removeEventListener("pagehide", markLeft);
      if (left || document.hidden) return;
      rememberInstalled(key, false);
      if (item.iosNativeOnly) {
        showInstallModal(item, {
          title: item.name || "Uygulama",
          body:
            item.iosHelp ||
            "Bu uygulama iPhone tarayıcısında çalışmaz. Kurulu native sürüm gerekir.",
          installLabel: "iOS kurulum sayfası",
          hideInstall: !item.iosInstallUrl,
          hideWeb: true,
        });
        return;
      }
      if (fallback) openUrl(fallback);
    }, knownInstalled(key) ? 2200 : 1400);
    return true;
  }

  async function launchItem(item) {
    if (!item) return;

    // Android Hub APK: önce tara, kuruluysa uygulamayı aç; Safari/Chrome’a düşme.
    if (isCapacitor() && item.packageId && item.preferNative !== false) {
      var installed = await canLaunchPackage(item.packageId);
      if (installed) {
        var ok = await launchPackage(item.packageId);
        if (ok) return;
      }
      if (item.kind === "game" && item.url) {
        await openUrl(item.url);
        return;
      }
      if (item.installUrl) {
        showInstallModal(item);
        return;
      }
      if (item.url) {
        await openUrl(item.url);
        return;
      }
    }

    // Android tarayıcı / PWA: yüklü uygulamayı intent ile aç, yoksa web.
    if (!isCapacitor() && isAndroidBrowser() && item.packageId && item.preferNative !== false) {
      if (launchAndroidIntent(item)) return;
    }

    // iPhone: scheme varsa önce kurulu uygulamayı dene; sonucu hafızaya yaz.
    if (!isCapacitor() && isIos() && item.iosScheme && item.preferNative !== false) {
      if (launchIosNative(item)) return;
    }

    // iPhone: native-only apps (Citygate) cannot log in from Safari.
    if (!isCapacitor() && isIos() && item.iosNativeOnly) {
      showInstallModal(item, {
        title: item.name || "Uygulama",
        body:
          item.iosHelp ||
          "Bu uygulama iPhone tarayıcısında çalışmaz. Kurulu native sürüm gerekir.",
        installLabel: "iOS kurulum sayfası",
        hideInstall: !item.iosInstallUrl,
        hideWeb: true,
      });
      return;
    }

    if (!isCapacitor() && isIos() && item.iosUnavailable) {
      showInstallModal(item, {
        title: item.name || "Uygulama",
        body: item.iosHelp || "Bu kutu iPhone’da henüz açılamıyor.",
        hideInstall: true,
        hideWeb: true,
      });
      return;
    }

    if (item.url) await openUrl(item.url);
  }

  function tileEl(item, kind) {
    var a = document.createElement("a");
    a.className = "tile" + (kind === "game" ? " game" : "");
    a.href = item.url || item.installUrl || "#";
    a.rel = "noopener";

    var art = document.createElement("div");
    art.className = "tile-art" + (item.tone ? " " + item.tone : "");
    if (item.icon) {
      var img = document.createElement("img");
      img.src = item.icon;
      img.alt = "";
      img.width = 48;
      img.height = 48;
      art.appendChild(img);
    } else {
      art.textContent = item.mark || (item.name || "?").slice(0, 2).toUpperCase();
    }

    var copy = document.createElement("div");
    copy.className = "tile-copy";
    var strong = document.createElement("strong");
    strong.textContent = item.name;
    var span = document.createElement("span");
    span.textContent = item.blurb || "";
    copy.appendChild(strong);
    copy.appendChild(span);

    a.appendChild(art);
    a.appendChild(copy);

    a.addEventListener("click", function (e) {
      e.preventDefault();
      launchItem(item);
    });
    return a;
  }

  function fill(id, list, kind) {
    var root = document.getElementById(id);
    if (!root) return;
    root.innerHTML = "";
    (list || []).forEach(function (item) {
      root.appendChild(tileEl(item, kind));
    });
  }

  function withKind(list, kind) {
    return (list || []).map(function (item) {
      var copy = Object.assign({}, item);
      copy.kind = kind;
      return copy;
    });
  }

  function renderCatalog() {
    fill("apps-grid", withKind(cfg.apps, "app"), "app");
    fill("tools-grid", withKind(cfg.tools, "tool"), "tool");
    fill("wip-tools-grid", withKind(cfg.wipTools, "tool"), "tool");
    fill("games-grid", withKind(cfg.games, "game"), "game");
  }

  function applyCatalog(catalog) {
    if (!catalog || typeof catalog !== "object") return;
    if (Array.isArray(catalog.apps)) cfg.apps = catalog.apps;
    if (Array.isArray(catalog.tools)) cfg.tools = catalog.tools;
    if (Array.isArray(catalog.wipTools)) cfg.wipTools = catalog.wipTools;
    if (Array.isArray(catalog.games)) cfg.games = catalog.games;
    window.ATLAS_HUB = cfg;
  }

  async function readJson(url) {
    var res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error("catalog " + res.status);
    return res.json();
  }

  async function loadCatalog() {
    var remote = cfg.catalogUrl || "https://alid67-git.github.io/AtlasHub/catalog.json";
    var stamp = remote + (remote.indexOf("?") >= 0 ? "&" : "?") + "t=" + Date.now();
    try {
      applyCatalog(await readJson(stamp));
      return;
    } catch (_) {}
    try {
      applyCatalog(await readJson("catalog.json?t=" + Date.now()));
    } catch (_) {}
  }

  renderCatalog();
  loadCatalog().then(function () {
    renderCatalog();
    refreshInstalledApps();
  });

  refreshInstalledApps();
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) refreshInstalledApps();
  });
  window.addEventListener("pageshow", function () {
    refreshInstalledApps();
  });

  var btnInstall = document.getElementById("btn-install");
  var btnWeb = document.getElementById("btn-open-web");
  var btnClose = document.getElementById("btn-install-close");
  var modal = document.getElementById("install-modal");

  if (btnInstall) {
    btnInstall.addEventListener("click", function () {
      var installTarget =
        pendingItem &&
        (isIos() && pendingItem.iosInstallUrl
          ? pendingItem.iosInstallUrl
          : pendingItem.installUrl);
      if (installTarget) openUrl(installTarget);
    });
  }
  if (btnWeb) {
    btnWeb.addEventListener("click", function () {
      if (pendingItem && pendingItem.url) openUrl(pendingItem.url);
      hideInstallModal();
    });
  }
  if (btnClose) btnClose.addEventListener("click", hideInstallModal);
  if (modal) {
    modal.addEventListener("click", function (e) {
      if (e.target === modal) hideInstallModal();
    });
  }
})();
