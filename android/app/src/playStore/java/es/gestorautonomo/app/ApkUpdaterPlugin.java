package es.gestorautonomo.app;

import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Expone la información de versión instalada para la build distribuida en Google Play.
 * La descarga e instalación directa de APKs externos está deshabilitada para cumplir las
 * políticas de Google Play Store (sin REQUEST_INSTALL_PACKAGES).
 */
@CapacitorPlugin(name = "ApkUpdater")
public class ApkUpdaterPlugin extends Plugin {

    @PluginMethod
    public void getInstalledVersion(PluginCall call) {
        try {
            PackageInfo info = readInstalledPackageInfo();
            long versionCode = extractVersionCode(info);
            String versionName = info.versionName != null ? info.versionName : "1.0.0";

            JSObject ret = new JSObject();
            ret.put("versionCode", versionCode);
            ret.put("versionName", versionName);
            ret.put("packageName", getContext().getPackageName());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("No se pudo leer la versión instalada: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void checkForUpdate(PluginCall call) {
        call.reject("Las actualizaciones se gestionan automáticamente a través de Google Play Store.");
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        call.reject("La instalación directa de APKs está deshabilitada en la versión de Google Play Store.");
    }

    private PackageInfo readInstalledPackageInfo() throws PackageManager.NameNotFoundException {
        PackageManager pm = getContext().getPackageManager();
        String pkg = getContext().getPackageName();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return pm.getPackageInfo(pkg, PackageManager.PackageInfoFlags.of(0));
        }
        return pm.getPackageInfo(pkg, 0);
    }

    private long extractVersionCode(PackageInfo info) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            return info.getLongVersionCode();
        }
        //noinspection deprecation
        return info.versionCode;
    }
}
