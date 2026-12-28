(function () {
  var cfg = window.ATLAS_HUB || { apps: [], tools: [], wipTools: [], games: [], version: "0.0.0" };
  var pendingItem = null;

  function setAppHeight() {
    var h =
      (window.visualViewport && window.visualViewport.height) ||
      window.innerHeight ||
      document.documentElement.clientHeight;
    if (!h) return;
    document.documentElement.style.setProperty("--app-height", Math.round(h) + "px");
  }
  setAppHeight();
  window.addEventListener("resize", setAppHeight);
  window.addEventListener("orientationchange", function () {
    setTimeout(setAppHeight, 120);
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", setAppHeight);
  }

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

  // Capacitor AppLauncher Android: url = ham paket adı (ör. com.rideatlas.rideatlas).
  // "package:" öneki getPackageInfo’yu bozar → her zaman “kurulu değil” görünür.
  async function canLaunchPackage(packageId) {
    if (!packageId || !isCapacitor() || !plugins().AppLauncher) return false;
    try {
      var res = await plugins().AppLauncher.canOpenUrl({ url: packageId });
      return !!(res && res.value);
    } catch (_) {
      return false;
    }
  }

  async function launchPackage(packageId) {
    if (!packageId || !plugins().AppLauncher) return false;
    try {
      var res = await plugins().AppLauncher.openUrl({ url: packageId });
      return !!(res && res.completed);
    } catch (_) {
      return false;
    }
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

  /** iPhone Safari/PWA: try native app in a hidden frame; never send Safari
   *  the custom scheme as a top-level address. Missing apps then show
   *  “adres geçersiz”. Fallback is the https web app. */
  function launchIosNative(item) {
    var scheme = normalizeScheme(item.iosScheme);
    if (!scheme) return false;
    var fallback = item.url || item.iosInstallUrl;
    var left = false;
    function markLeft() {
      left = true;
    }
    document.addEventListener("visibilitychange", markLeft);
    window.addEventListener("pagehide", markLeft);
    try {
      var iframe = document.createElement("iframe");
      iframe.setAttribute("aria-hidden", "true");
      iframe.style.cssText = "display:none;width:0;height:0;border:0;position:absolute";
      iframe.src = scheme;
      document.body.appendChild(iframe);
      setTimeout(function () {
        try {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        } catch (_) {}
      }, 2000);
    } catch (_) {}
    setTimeout(function () {
      document.removeEventListener("visibilitychange", markLeft);
      window.removeEventListener("pagehide", markLeft);
      if (left || document.hidden) return;
      // Native-only apps have no Safari fallback; show install help instead of a dead URL.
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
    }, 1200);
    return true;
  }

  async function launchItem(item) {
    if (!item) return;

    // Android: kuruluysa native aç; değilse oyun/web yedek veya kurulum.
    // packageId yeterli — installUrl olmasa da yüklü uygulamayı aç.
    if (isCapacitor() && item.packageId && item.preferNative !== false) {
      var installed = await canLaunchPackage(item.packageId);
      if (installed) {
        var ok = await launchPackage(item.packageId);
        if (ok) return;
      }
      // Oyunlar web’de de çalışır — kurulu değilse siteyi aç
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

    // iPhone: native scheme varsa önce kurulu uygulamayı dene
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

  fill("apps-grid", withKind(cfg.apps, "app"), "app");
  fill("tools-grid", withKind(cfg.tools, "tool"), "tool");
  fill("wip-tools-grid", withKind(cfg.wipTools, "tool"), "tool");
  fill("games-grid", withKind(cfg.games, "game"), "game");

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
