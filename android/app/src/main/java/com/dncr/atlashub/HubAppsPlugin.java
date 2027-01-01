package com.dncr.atlashub;

import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;

/**
 * Kurulu uygulamaları paket adıyla tarar ve doğrudan başlatır.
 * AppLauncher.openUrl paket adını ACTION_VIEW URI sanıp tarayıcıya düşebiliyordu.
 */
@CapacitorPlugin(name = "HubApps")
public class HubAppsPlugin extends Plugin {
    private static final String PREFS = "atlas_hub_installed";

    @PluginMethod
    public void scan(PluginCall call) {
        JSArray packages = call.getArray("packages");
        JSObject installed = new JSObject();
        JSObject versions = new JSObject();
        PackageManager pm = getContext().getPackageManager();
        if (packages != null) {
            for (int i = 0; i < packages.length(); i++) {
                String pkg = packages.optString(i, "");
                if (pkg.isEmpty()) continue;
                boolean yes = isInstalled(pm, pkg);
                installed.put(pkg, yes);
                if (yes) {
                    String ver = installedVersion(pm, pkg);
                    if (ver != null && !ver.isEmpty()) versions.put(pkg, ver);
                }
            }
        }
        persist(installed);
        JSObject ret = new JSObject();
        ret.put("installed", installed);
        ret.put("versions", versions);
        call.resolve(ret);
    }

    @PluginMethod
    public void launch(PluginCall call) {
        String pkg = call.getString("packageId", "");
        JSObject ret = new JSObject();
        if (pkg.isEmpty()) {
            call.reject("packageId required");
            return;
        }
        PackageManager pm = getContext().getPackageManager();
        Intent intent = pm.getLaunchIntentForPackage(pkg);
        if (intent == null) {
            ret.put("completed", false);
            ret.put("installed", false);
            call.resolve(ret);
            return;
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
            ret.put("completed", true);
            ret.put("installed", true);
            call.resolve(ret);
        } catch (Exception e) {
            ret.put("completed", false);
            ret.put("installed", true);
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void remembered(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS, 0);
        JSObject ret = new JSObject();
        ret.put("json", prefs.getString("map", "{}"));
        ret.put("hubVersion", prefs.getString("hubVersion", ""));
        call.resolve(ret);
    }

    private String installedVersion(PackageManager pm, String pkg) {
        try {
            android.content.pm.PackageInfo info = pm.getPackageInfo(pkg, 0);
            return info != null ? info.versionName : null;
        } catch (Exception e) {
            return null;
        }
    }

    private boolean isInstalled(PackageManager pm, String pkg) {
        try {
            if (pm.getLaunchIntentForPackage(pkg) != null) return true;
        } catch (Exception ignored) {
        }
        try {
            pm.getPackageInfo(pkg, 0);
            return true;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    private void persist(JSObject installed) {
        try {
            SharedPreferences prefs = getContext().getSharedPreferences(PREFS, 0);
            prefs.edit()
                    .putString("map", installed.toString())
                    .putString("hubVersion", "")
                    .apply();
        } catch (Exception ignored) {
        }
    }
}
