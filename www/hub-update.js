/**
 * Atlas Hub güncelleme — MedyaAtlas / DNCR hub tarzı.
 * Android Capacitor APK: GitHub Releases kontrol + indir + kur.
 * iPhone Safari/PWA: Ad Hoc kurulum sayfası (MedyaAtlas/DayAtlas/RideAtlas)
 * veya Sideloadly IPA. Hub sürümü sayfa yenilemeyle gelir.
 */
(function () {
  "use strict";

  var CFG = window.ATLAS_HUB || {
    version: "0",
    githubOwner: "alid67-git",
    githubRepo: "AtlasHub",
  };
  var LAST_CHECK_KEY = "atlas_hub_update_last_check";
  var IOS_SEEN_KEY = "atlas_hub_ios_seen_v1";
  var MIN_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
  var TAG_PREFIX = (CFG.releaseTagPrefix || "hub-v").toLowerCase();
  var APK_RE = CFG.apkNamePattern || /AtlasHub(?:-.*)?\.apk$/i;

  var COPY = {
    dlProgress: "İndiriliyor… {pct}%",
    dlDone: "İndirme tamam — kurulum açılıyor…",
    installOpening: "Kurulum ekranı açılıyor…",
    installOpened: "Kurulum ekranı açıldı",
    installFail: "Kurulum açılamadı — tarayıcıdan dene",
    apkAndroidOnly: "APK güncelleme yalnızca Android hub’da",
    offline: "Çevrimdışı — güncelleme kontrol edilemedi",
    checking: "Güncelleme kontrol ediliyor…",
    noVersion: "Sürüm bilgisi alınamadı",
    upToDate: "Güncelsin (v{ver})",
    checkFail: "Güncelleme kontrolü başarısız",
    readyBody: "Sizin: v{current}\nGüncel: v{ver}\n\nİndirip kurunca hub güncellenir.",
    iosNoApk: "iPhone’da APK yok — Safari’den sayfayı yenilemen yeterli",
    noApkLink: "APK linki yok",
    downloadFail: "İndirme başarısız — tarayıcı açılıyor",
    apkOpenFail: "APK açılamadı",
    iosUpToDate: "iPhone uygulamaları güncel",
    iosReadyBody:
      "Yeni paket var. Ad Hoc uygulamada eski sürümü silip Safari’den Yükle. Sideloadly uygulamada IPA’yı indirip yeniden yükle.",
    iosAdhocHint: "Ad Hoc · Safari’de Yükle",
    iosSideloadHint: "Sideloadly · IPA indir",
  };

  var pending = null;
  var installing = false;
  var progressHideTimer = null;
  var stallTimer = null;
  var lastProgressPct = 0;
  var STALL_TIMEOUT_MS = 25000;

  function $(id) {
    return document.getElementById(id);
  }

  function t(key, vars) {
    var s = COPY[key] || key;
    if (vars) {
      Object.keys(vars).forEach(function (k) {
        s = s.replace(new RegExp("\\{" + k + "\\}", "g"), String(vars[k]));
      });
    }
    return s;
  }

  function clearStallTimer() {
    if (stallTimer) {
      clearTimeout(stallTimer);
      stallTimer = null;
    }
  }

  function armStallTimer(url) {
    clearStallTimer();
    lastProgressPct = 0;
    stallTimer = setTimeout(function () {
      if (!installing || lastProgressPct > 0) return;
      console.warn("Atlas Hub APK download stalled at 0% — opening browser");
      hideDownloadProgress(0);
      toast(t("downloadFail"));
      installing = false;
      if (url) openExternal(url);
    }, STALL_TIMEOUT_MS);
  }

  function showDownloadProgress(percent, label) {
    var wrap = $("hub-dl-progress");
    var fill = $("hub-dl-fill");
    var text = $("hub-dl-label");
    if (!wrap) return;
    clearTimeout(progressHideTimer);
    var pct = Math.max(0, Math.min(100, Number(percent) || 0));
    if (pct > lastProgressPct) lastProgressPct = pct;
    if (pct > 0) clearStallTimer();
    wrap.hidden = false;
    if (fill) fill.style.width = pct + "%";
    if (text) {
      text.textContent =
        label || (pct >= 100 ? t("dlDone") : t("dlProgress", { pct: pct }));
    }
  }

  function hideDownloadProgress(delayMs) {
    clearTimeout(progressHideTimer);
    clearStallTimer();
    var run = function () {
      var wrap = $("hub-dl-progress");
      var fill = $("hub-dl-fill");
      if (wrap) wrap.hidden = true;
      if (fill) fill.style.width = "0%";
    };
    if (delayMs && delayMs > 0) progressHideTimer = setTimeout(run, delayMs);
    else run();
  }

  function isAndroidHubApk() {
    try {
      var C = window.Capacitor;
      if (!C || typeof C.isNativePlatform !== "function" || !C.isNativePlatform()) {
        return false;
      }
      if (typeof C.getPlatform === "function") {
        return C.getPlatform() === "android";
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  function isIosHub() {
    if (isAndroidHubApk()) return false;
    var ua = navigator.userAgent || "";
    if (/iPad|iPhone|iPod/.test(ua)) return true;
    return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  }

  function hideApkUpdateUi() {
    var btnCheck = $("btn-hub-check-update");
    if (btnCheck) {
      btnCheck.hidden = true;
      btnCheck.style.display = "none";
    }
    var actions = document.querySelector(".hub-actions");
    if (actions) {
      actions.hidden = true;
      actions.style.display = "none";
    }
    hideModal();
  }

  function showUpdateUi() {
    var btnCheck = $("btn-hub-check-update");
    if (btnCheck) {
      btnCheck.hidden = false;
      btnCheck.style.display = "";
    }
    var actions = document.querySelector(".hub-actions");
    if (actions) {
      actions.hidden = false;
      actions.style.display = "";
    }
  }

  function parseVersion(raw) {
    return String(raw || "")
      .trim()
      .replace(/^hub-v/i, "")
      .replace(/^v/i, "");
  }

  function compareVersions(a, b) {
    var pa = parseVersion(a)
      .split(".")
      .map(function (n) {
        return parseInt(n, 10) || 0;
      });
    var pb = parseVersion(b)
      .split(".")
      .map(function (n) {
        return parseInt(n, 10) || 0;
      });
    var len = Math.max(pa.length, pb.length);
    for (var i = 0; i < len; i++) {
      var diff = (pa[i] || 0) - (pb[i] || 0);
      if (diff !== 0) return diff > 0 ? 1 : -1;
    }
    return 0;
  }

  function toast(msg) {
    var el = $("hub-toast");
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () {
      el.hidden = true;
    }, 3200);
  }

  function getHubApkPlugin() {
    try {
      var C = window.Capacitor;
      if (!C || typeof C.isNativePlatform !== "function" || !C.isNativePlatform()) {
        return null;
      }
      if (C.Plugins && C.Plugins.HubApk) return C.Plugins.HubApk;
      if (typeof C.registerPlugin === "function") return C.registerPlugin("HubApk");
    } catch (_) {}
    return null;
  }

  async function openExternal(url) {
    if (!url) return;
    var plugin = getHubApkPlugin();
    if (plugin && typeof plugin.openExternal === "function") {
      await plugin.openExternal({ url: url });
      return;
    }
    try {
      if (window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.Browser) {
        Capacitor.Plugins.Browser.open({ url: url });
        return;
      }
    } catch (_) {}
    window.open(url, "_blank", "noopener");
  }

  async function downloadAndInstall(url) {
    var plugin = getHubApkPlugin();
    if (!plugin || typeof plugin.downloadAndInstall !== "function") {
      await openExternal(url);
      return { mode: "browser" };
    }
    try {
      if (typeof plugin.addListener === "function" && !downloadAndInstall._bound) {
        downloadAndInstall._bound = true;
        plugin.addListener("downloadProgress", function (ev) {
          var pct =
            ev && typeof ev.percent === "number"
              ? ev.percent
              : ev && ev.total > 0
                ? Math.round((100 * (ev.bytes || 0)) / ev.total)
                : 0;
          showDownloadProgress(pct);
        });
        plugin.addListener("installReady", function () {
          showDownloadProgress(100, t("installOpening"));
          toast(t("installOpened"));
          installing = false;
          hideDownloadProgress(2200);
        });
        plugin.addListener("installError", function () {
          hideDownloadProgress(0);
          toast(t("installFail"));
          installing = false;
          if (pending && pending.apkUrl) openExternal(pending.apkUrl);
        });
      }
    } catch (_) {}
    showDownloadProgress(0, t("dlProgress", { pct: 0 }));
    armStallTimer(url);
    try {
      var result = await plugin.downloadAndInstall({ url: url });
      return { mode: "native", result: result };
    } catch (err) {
      clearStallTimer();
      throw err;
    }
  }

  function shouldSkip(force) {
    if (force) return false;
    try {
      var last = Number(localStorage.getItem(LAST_CHECK_KEY) || 0);
      return Date.now() - last < MIN_CHECK_INTERVAL_MS;
    } catch (_) {
      return false;
    }
  }

  function markChecked() {
    try {
      localStorage.setItem(LAST_CHECK_KEY, String(Date.now()));
    } catch (_) {}
  }

  function findHubRelease(releases) {
    var list = Array.isArray(releases) ? releases : [];
    for (var i = 0; i < list.length; i++) {
      var rel = list[i];
      if (rel.draft || rel.prerelease) continue;
      var tag = String(rel.tag_name || "").toLowerCase();
      var assets = Array.isArray(rel.assets) ? rel.assets : [];
      var apk = null;
      for (var j = 0; j < assets.length; j++) {
        if (APK_RE.test(assets[j].name || "")) {
          apk = assets[j];
          break;
        }
      }
      if (!apk) continue;
      if (!tag.startsWith(TAG_PREFIX) && !/^v?\d/.test(tag)) continue;
      return {
        version: parseVersion(rel.tag_name || rel.name),
        tag: rel.tag_name,
        name: rel.name || rel.tag_name,
        notes: rel.body || "",
        htmlUrl: rel.html_url,
        apkUrl: apk.browser_download_url || null,
      };
    }
    return null;
  }

  async function fetchHubLatest() {
    var owner = CFG.githubOwner || "alid67-git";
    var repo = CFG.githubRepo || "AtlasHub";
    var url = "https://api.github.com/repos/" + owner + "/" + repo + "/releases?per_page=30";
    var res = await fetch(url, { headers: { Accept: "application/vnd.github+json" } });
    if (!res.ok) throw new Error("release-fetch " + res.status);
    return findHubRelease(await res.json());
  }

  function iosApps() {
    var lists = [CFG.apps, CFG.tools, CFG.wipTools, CFG.games];
    var out = [];
    lists.forEach(function (list) {
      (list || []).forEach(function (item) {
        if (item && item.iosUpdate && item.iosInstallUrl) out.push(item);
      });
    });
    return out;
  }

  function loadIosSeen() {
    try {
      var raw = localStorage.getItem(IOS_SEEN_KEY);
      var parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function saveIosSeen(map) {
    try {
      localStorage.setItem(IOS_SEEN_KEY, JSON.stringify(map || {}));
    } catch (_) {}
  }

  function versionFromText(text) {
    var s = String(text || "");
    var m =
      s.match(/Sürüm\s+(\d+\.\d+(?:\.\d+)?)/i) ||
      s.match(/Version:\s*(\d+\.\d+(?:\.\d+)?)/i) ||
      s.match(/install-(\d+\.\d+(?:\.\d+)?)(?:-\d+)?\.html/i) ||
      s.match(/(\d+\.\d+\.\d+)/);
    return m ? m[1] : "";
  }

  async function fetchText(url) {
    var res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error("fetch " + res.status);
    return res.text();
  }

  async function latestFromInstallPage(url) {
    var html = await fetchText(url);
    var redirect = html.match(/install-[\d.]+(?:-\d+)?\.html/i);
    if (redirect && url.indexOf(redirect[0]) < 0) {
      var next = url.replace(/[^/]+$/, redirect[0]);
      try {
        html = await fetchText(next);
      } catch (_) {}
    }
    var ver = versionFromText(html);
    return {
      version: ver || "",
      fingerprint: ver || html.slice(0, 80),
    };
  }

  function pickAsset(assets, upd) {
    var list = Array.isArray(assets) ? assets : [];
    var i;
    if (upd.assetName) {
      for (i = 0; i < list.length; i++) {
        if ((list[i].name || "") === upd.assetName) return list[i];
      }
    }
    if (upd.assetSuffix) {
      var suffix = String(upd.assetSuffix).toLowerCase();
      for (i = 0; i < list.length; i++) {
        var name = String(list[i].name || "").toLowerCase();
        if (name.endsWith(suffix) && name.indexOf("unsigned") >= 0) return list[i];
      }
      for (i = 0; i < list.length; i++) {
        if (String(list[i].name || "").toLowerCase().endsWith(suffix)) return list[i];
      }
    }
    return null;
  }

  function releaseFingerprint(rel, asset) {
    return (
      (asset && (asset.digest || asset.updated_at || String(asset.id))) ||
      (rel && rel.updated_at) ||
      ""
    );
  }

  async function latestFromGithubAsset(upd) {
    var owner = upd.githubOwner || CFG.githubOwner || "alid67-git";
    var repo = upd.githubRepo;
    var headers = { Accept: "application/vnd.github+json" };
    if (upd.scanReleases) {
      var listRes = await fetch(
        "https://api.github.com/repos/" + owner + "/" + repo + "/releases?per_page=20",
        { headers: headers, cache: "no-store" }
      );
      if (!listRes.ok) throw new Error("release-list " + listRes.status);
      var list = await listRes.json();
      if (!Array.isArray(list)) throw new Error("release-list");
      for (var r = 0; r < list.length; r++) {
        var relScan = list[r];
        if (!relScan || relScan.draft) continue;
        var assetScan = pickAsset(relScan.assets, upd);
        if (!assetScan) continue;
        return {
          version: versionFromText(
            (relScan.tag_name || "") + "\n" + (relScan.name || "") + "\n" + (relScan.body || "")
          ),
          fingerprint: releaseFingerprint(relScan, assetScan),
          downloadUrl: assetScan.browser_download_url || "",
        };
      }
      throw new Error("ipa-missing");
    }
    var tag = upd.releaseTag;
    var url =
      "https://api.github.com/repos/" +
      owner +
      "/" +
      repo +
      "/releases/tags/" +
      encodeURIComponent(tag);
    var res = await fetch(url, { headers: headers, cache: "no-store" });
    if (!res.ok) throw new Error("release " + res.status);
    var rel = await res.json();
    var asset = pickAsset(rel.assets, upd);
    return {
      version: versionFromText((rel.tag_name || "") + "\n" + (rel.name || "") + "\n" + (rel.body || "")),
      fingerprint: releaseFingerprint(rel, asset),
      downloadUrl: (asset && asset.browser_download_url) || "",
    };
  }

  function hubAppsPlugin() {
    try {
      var C = window.Capacitor;
      if (!C || !C.isNativePlatform || !C.isNativePlatform()) return null;
      if (C.Plugins && C.Plugins.HubApps) return C.Plugins.HubApps;
      if (typeof C.registerPlugin === "function") return C.registerPlugin("HubApps");
    } catch (_) {}
    return null;
  }

  function androidTrackApps() {
    var lists = [CFG.apps, CFG.tools, CFG.wipTools, CFG.games];
    var out = [];
    var seenPkg = {};
    lists.forEach(function (list) {
      (list || []).forEach(function (item) {
        if (!item || !item.packageId || !item.installUrl) return;
        if (seenPkg[item.packageId]) return;
        var m = String(item.installUrl).match(
          /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/releases\/download\/([^/]+)\/([^/?#]+)/i
        );
        if (!m) return;
        seenPkg[item.packageId] = true;
        out.push({
          id: item.id,
          name: item.name,
          packageId: item.packageId,
          installUrl: item.installUrl,
          owner: m[1],
          repo: m[2],
          tag: m[3],
          assetName: m[4],
        });
      });
    });
    return out;
  }

  async function installedAndroidVersions(packages) {
    var plugin = hubAppsPlugin();
    if (!plugin || typeof plugin.scan !== "function") return {};
    try {
      var scanned = await plugin.scan({ packages: packages });
      return (scanned && scanned.versions) || {};
    } catch (_) {
      return {};
    }
  }

  async function checkAndroidApps(opts) {
    opts = opts || {};
    var silent = !!opts.silent;
    var apps = androidTrackApps();
    if (!apps.length) return { status: "none" };
    var versions = await installedAndroidVersions(
      apps.map(function (a) {
        return a.packageId;
      })
    );
    var updates = [];
    for (var i = 0; i < apps.length; i++) {
      var app = apps[i];
      var current = versions[app.packageId];
      if (!current) continue;
      try {
        var latest = await latestFromGithubAsset({
          githubOwner: app.owner,
          githubRepo: app.repo,
          releaseTag: app.tag,
          assetName: app.assetName,
        });
        if (!latest || !latest.version) continue;
        if (compareVersions(latest.version, current) > 0) {
          updates.push({
            id: app.id,
            name: app.name,
            version: latest.version,
            current: current,
            installUrl: app.installUrl,
            kind: "android",
          });
        }
      } catch (err) {
        console.warn("Android app update check failed", app.id, err);
      }
    }
    if (!updates.length) return { status: "up-to-date" };
    showAndroidAppsModal(updates);
    return { status: "available", items: updates };
  }

  function showAndroidAppsModal(items) {
    pending = { mode: "android-apps", items: items };
    var modal = $("hub-update-modal");
    var body = $("hub-update-body");
    var list = $("hub-ios-update-list");
    var btnNow = $("btn-hub-update-now");
    var title = $("hub-update-title");
    if (!modal || !body) return;
    if (title) title.textContent = "Uygulama güncellemesi";
    body.textContent = "Kurulu uygulamalarda yeni APK var. İndirip kurunca güncellenir.";
    if (btnNow) btnNow.hidden = true;
    if (list) {
      list.innerHTML = "";
      items.forEach(function (row) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "hub-ios-update-item";
        btn.innerHTML =
          row.name +
          "<span>Sizin: v" +
          row.current +
          " · Güncel: v" +
          row.version +
          "</span>";
        btn.addEventListener("click", function () {
          hideModal();
          downloadAndInstall(row.installUrl);
        });
        list.appendChild(btn);
      });
      list.hidden = false;
    }
    modal.hidden = false;
  }

  async function fetchIosLatest(item) {
    var upd = item.iosUpdate || {};
    if (upd.versionUrl) return latestFromInstallPage(upd.versionUrl);
    if (upd.githubRepo && (upd.releaseTag || upd.scanReleases)) return latestFromGithubAsset(upd);
    throw new Error("ios-update-config");
  }

  function showModal(info) {
    pending = info;
    var modal = $("hub-update-modal");
    var body = $("hub-update-body");
    var list = $("hub-ios-update-list");
    var btnNow = $("btn-hub-update-now");
    if (!modal || !body) return;
    if (list) {
      list.innerHTML = "";
      list.hidden = true;
    }
    if (btnNow) btnNow.hidden = false;
    body.textContent = t("readyBody", {
      current: CFG.version || "?",
      ver: info.version || "?",
    });
    modal.hidden = false;
  }

  function showIosModal(items) {
    pending = { mode: "ios", items: items };
    var modal = $("hub-update-modal");
    var body = $("hub-update-body");
    var list = $("hub-ios-update-list");
    var btnNow = $("btn-hub-update-now");
    var title = $("hub-update-title");
    if (!modal || !body) return;
    if (title) title.textContent = "Yeni sürüm hazır";
    body.textContent = t("iosReadyBody");
    if (btnNow) btnNow.hidden = true;
    if (list) {
      list.innerHTML = "";
      items.forEach(function (row) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "hub-ios-update-item";
        var hint =
          row.kind === "sideload" ? t("iosSideloadHint") : t("iosAdhocHint");
        var ver = row.version ? "v" + row.version : "yeni paket";
        btn.innerHTML =
          row.name +
          "<span>" +
          ver +
          " · " +
          hint +
          "</span>";
        btn.addEventListener("click", function () {
          openIosUpdate(row);
        });
        list.appendChild(btn);
      });
      list.hidden = false;
    }
    modal.hidden = false;
  }

  function hideModal() {
    var modal = $("hub-update-modal");
    if (modal) modal.hidden = true;
  }

  function openIosUpdate(row) {
    if (!row || !row.installUrl) return;
    var seen = loadIosSeen();
    seen[row.id] = row.fingerprint;
    saveIosSeen(seen);
    hideModal();
    var url = row.installUrl;
    if (!/^https?:/i.test(url)) {
      url = new URL(url, window.location.href).href;
    }
    window.location.href = url;
  }

  async function checkIos(opts) {
    opts = opts || {};
    var force = !!opts.force;
    var silent = opts.silent !== false;
    if (shouldSkip(force)) return { status: "skipped" };
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      if (!silent) toast(t("offline"));
      return { status: "error" };
    }
    if (!silent) toast(t("checking"));
    markChecked();
    var apps = iosApps();
    var seen = loadIosSeen();
    var firstRun = Object.keys(seen).length === 0;
    var updates = [];
    var nextSeen = Object.assign({}, seen);
    for (var i = 0; i < apps.length; i++) {
      var item = apps[i];
      try {
        var latest = await fetchIosLatest(item);
        if (!latest || !latest.fingerprint) continue;
        var prev = seen[item.id];
        if (!prev) {
          nextSeen[item.id] = latest.fingerprint;
          if (!firstRun || !silent) {
            updates.push({
              id: item.id,
              name: item.name,
              version: latest.version,
              fingerprint: latest.fingerprint,
              installUrl: item.iosInstallUrl,
              kind: (item.iosUpdate && item.iosUpdate.kind) || "adhoc",
            });
          }
          continue;
        }
        if (prev !== latest.fingerprint) {
          updates.push({
            id: item.id,
            name: item.name,
            version: latest.version,
            fingerprint: latest.fingerprint,
            installUrl: item.iosInstallUrl,
            kind: (item.iosUpdate && item.iosUpdate.kind) || "adhoc",
          });
        }
      } catch (err) {
        console.warn("iOS update check failed", item.id, err);
      }
    }
    if (firstRun) saveIosSeen(nextSeen);
    if (!updates.length) {
      if (!silent) toast(t("iosUpToDate"));
      return { status: "up-to-date" };
    }
    showIosModal(updates);
    return { status: "available", items: updates };
  }

  async function check(opts) {
    opts = opts || {};
    var force = !!opts.force;
    var silent = opts.silent !== false;
    if (isIosHub()) return checkIos(opts);
    if (!isAndroidHubApk()) {
      if (!silent) toast(t("apkAndroidOnly"));
      return { status: "skipped-platform" };
    }
    if (shouldSkip(force)) return { status: "skipped" };
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      if (!silent) toast(t("offline"));
      return { status: "error" };
    }
    if (!silent) toast(t("checking"));
    markChecked();
    try {
      var info = await fetchHubLatest();
      if (!info || !info.version) {
        if (!silent) toast(t("noVersion"));
        return { status: "error" };
      }
      if (compareVersions(info.version, CFG.version) <= 0) {
        var child = await checkAndroidApps({ silent: silent });
        if (child && child.status === "available") return child;
        if (!silent) toast(t("upToDate", { ver: CFG.version }));
        return { status: "up-to-date", version: info.version };
      }
      showModal(info);
      return Object.assign({ status: "available" }, info);
    } catch (err) {
      console.warn("Atlas Hub update check failed", err);
      if (!silent) toast(t("checkFail"));
      return { status: "error" };
    }
  }

  async function applyUpdate() {
    if (isIosHub()) {
      hideModal();
      return;
    }
    if (!isAndroidHubApk()) {
      hideModal();
      toast(t("iosNoApk"));
      return;
    }
    if (!pending || installing) return;
    var url = pending.apkUrl || pending.htmlUrl;
    if (!url) {
      toast(t("noApkLink"));
      return;
    }
    installing = true;
    var btn = $("btn-hub-update-now");
    if (btn) btn.disabled = true;
    hideModal();
    try {
      await downloadAndInstall(url);
    } catch (err) {
      console.warn("Atlas Hub update apply failed", err);
      hideDownloadProgress(0);
      toast(t("downloadFail"));
      try {
        await openExternal(url);
      } catch (_) {
        toast(t("apkOpenFail"));
      }
      installing = false;
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function init() {
    if (isIosHub()) {
      showUpdateUi();
      var iosBtn = $("btn-hub-check-update");
      if (iosBtn) {
        iosBtn.textContent = "Uygulama güncellemelerini kontrol et";
        iosBtn.addEventListener("click", function () {
          check({ force: true, silent: false });
        });
      }
      var iosLater = $("btn-hub-update-later");
      if (iosLater) iosLater.addEventListener("click", hideModal);
      var iosModal = $("hub-update-modal");
      if (iosModal) {
        iosModal.addEventListener("click", function (e) {
          if (e.target === iosModal) hideModal();
        });
      }
      setTimeout(function () {
        check({ force: false, silent: true });
      }, 1100);
      return;
    }

    if (!isAndroidHubApk()) {
      hideApkUpdateUi();
      return;
    }

    var btnCheck = $("btn-hub-check-update");
    if (btnCheck) {
      btnCheck.addEventListener("click", function () {
        check({ force: true, silent: false });
      });
    }
    var btnNow = $("btn-hub-update-now");
    if (btnNow) btnNow.addEventListener("click", function () {
      applyUpdate();
    });
    var btnLater = $("btn-hub-update-later");
    if (btnLater) btnLater.addEventListener("click", hideModal);
    var modal = $("hub-update-modal");
    if (modal) {
      modal.addEventListener("click", function (e) {
        if (e.target === modal) hideModal();
      });
    }

    setTimeout(function () {
      check({ force: false, silent: true });
    }, 1100);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  window.HubUpdate = { check: check, compareVersions: compareVersions, parseVersion: parseVersion };
})();
