package es.gestorautonomo.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.moduleinstall.InstallStatusListener;
import com.google.android.gms.common.moduleinstall.ModuleInstall;
import com.google.android.gms.common.moduleinstall.ModuleInstallClient;
import com.google.android.gms.common.moduleinstall.ModuleInstallRequest;
import com.google.android.gms.common.moduleinstall.ModuleInstallStatusUpdate;
import com.google.mlkit.common.MlKitException;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanner;
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

@CapacitorPlugin(name = "DocumentScanner")
public class DocumentScannerPlugin extends Plugin {

    private static final String TAG = "DocumentScanner";
    private static final String EVENT_INSTALL_PROGRESS = "googleDocumentScannerModuleInstallProgress";
    private static final String EVENT_SCAN_RESTORED_RESULT = "scanRestoredResult";

    private static final String PREFS_NAME = "obralocal_doc_scanner_prefs";
    private static final String KEY_SCAN_IN_FLIGHT = "scan_in_flight";
    private static final String KEY_PENDING_RESTORED_RESULT_JSON = "pending_restored_result_json";
    private static final String TEMP_DIR_NAME = "obralocal_tmp";
    private static final long PENDING_RESULT_MAX_AGE_MS = 30L * 60L * 1000L;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Object prefsLock = new Object();

    private ActivityResultLauncher<IntentSenderRequest> scannerLauncher;
    private PluginCall savedCall;
    private InstallStatusListener moduleInstallProgressListener;

    @Override
    public void load() {
        super.load();
        scannerLauncher = getActivity()
            .registerForActivityResult(
                new ActivityResultContracts.StartIntentSenderForResult(),
                this::handleScanActivityResult
            );
    }

    @Override
    protected void handleOnDestroy() {
        unregisterInstallListener();
        mainHandler.removeCallbacksAndMessages(null);
        executor.shutdownNow();
        super.handleOnDestroy();
    }

    @PluginMethod
    public void isGoogleDocumentScannerModuleAvailable(PluginCall call) {
        Context context = getContext();
        if (!isPlayServicesAvailable(context)) {
            JSObject ret = new JSObject();
            ret.put("available", false);
            ret.put("playServicesAvailable", false);
            ret.put("reason", "PLAY_SERVICES_UNAVAILABLE");
            call.resolve(ret);
            return;
        }

        try {
            GmsDocumentScanner scanner = GmsDocumentScanning.getClient(
                new GmsDocumentScannerOptions.Builder().build()
            );
            ModuleInstallClient client = ModuleInstall.getClient(context);
            client
                .areModulesAvailable(scanner)
                .addOnSuccessListener(response -> {
                    JSObject ret = new JSObject();
                    ret.put("available", response.areModulesAvailable());
                    ret.put("playServicesAvailable", true);
                    call.resolve(ret);
                })
                .addOnFailureListener(e -> {
                    Logger.warn(TAG, "Error consultando disponibilidad de módulo ML Kit: " + e.getMessage());
                    JSObject ret = new JSObject();
                    ret.put("available", false);
                    ret.put("playServicesAvailable", true);
                    ret.put("reason", classifyErrorCode(e, "PLAY_SERVICES_UNAVAILABLE", "MODULE_CHECK_FAILED"));
                    call.resolve(ret);
                });
        } catch (Exception e) {
            Logger.warn(TAG, "Excepción consultando disponibilidad de módulo ML Kit: " + e.getMessage());
            JSObject ret = new JSObject();
            ret.put("available", false);
            ret.put("playServicesAvailable", true);
            ret.put("reason", classifyErrorCode(e, "PLAY_SERVICES_UNAVAILABLE", "MODULE_CHECK_FAILED"));
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void installGoogleDocumentScannerModule(PluginCall call) {
        Context context = getContext();
        if (!isPlayServicesAvailable(context)) {
            call.reject("Google Play Services no disponible", "PLAY_SERVICES_UNAVAILABLE");
            return;
        }

        try {
            unregisterInstallListener();

            GmsDocumentScanner scanner = GmsDocumentScanning.getClient(
                new GmsDocumentScannerOptions.Builder().build()
            );
            ModuleInstallClient client = ModuleInstall.getClient(context);

            InstallStatusListener listener = update -> {
                @ModuleInstallStatusUpdate.InstallState
                int state = update.getInstallState();
                ModuleInstallStatusUpdate.ProgressInfo progressInfo = update.getProgressInfo();

                JSObject event = new JSObject();
                event.put("state", state);
                if (progressInfo != null) {
                    long total = progressInfo.getTotalBytesToDownload();
                    int progress = total > 0
                        ? (int) Math.max(0L, Math.min(100L, (100L * progressInfo.getBytesDownloaded()) / total))
                        : 0;
                    event.put("progress", progress);
                }
                notifyListeners(EVENT_INSTALL_PROGRESS, event);

                if (isTerminalInstallState(state)) {
                    unregisterInstallListener();
                }
            };
            moduleInstallProgressListener = listener;

            ModuleInstallRequest request = ModuleInstallRequest.newBuilder()
                .addApi(scanner)
                .setListener(listener)
                .build();

            client
                .installModules(request)
                .addOnSuccessListener(response -> {
                    boolean alreadyInstalled = response.areModulesAlreadyInstalled();
                    if (alreadyInstalled) {
                        unregisterInstallListener();
                    }
                    JSObject ret = new JSObject();
                    ret.put("alreadyInstalled", alreadyInstalled);
                    call.resolve(ret);
                })
                .addOnFailureListener(e -> {
                    unregisterInstallListener();
                    String msg = e.getMessage() != null ? e.getMessage() : "No se pudo instalar el módulo de escaneo.";
                    call.reject(msg, classifyErrorCode(e, "PLAY_SERVICES_UNAVAILABLE", "INSTALL_FAILED"));
                });
        } catch (Exception e) {
            unregisterInstallListener();
            String msg = e.getMessage() != null ? e.getMessage() : "No se pudo iniciar la instalación del módulo.";
            call.reject(msg, classifyErrorCode(e, "PLAY_SERVICES_UNAVAILABLE", "INSTALL_FAILED"));
        }
    }

    @PluginMethod
    public void scanDocument(PluginCall call) {
        Context context = getContext();
        if (!isPlayServicesAvailable(context)) {
            call.reject("Google Play Services no disponible", "PLAY_SERVICES_UNAVAILABLE");
            return;
        }

        Activity activity = getActivity();
        if (activity == null || activity.isFinishing()) {
            call.reject("La actividad no está disponible para iniciar el escáner.", "SCAN_START_FAILED");
            return;
        }

        if (scannerLauncher == null) {
            call.reject("El lanzador del escáner no está inicializado.", "SCAN_START_FAILED");
            return;
        }

        if (this.savedCall != null) {
            call.reject("Ya hay un escaneo en curso.", "SCAN_START_FAILED");
            return;
        }

        Boolean galleryAllowedObj = call.getBoolean("galleryImportAllowed", true);
        boolean galleryImportAllowed = galleryAllowedObj != null ? galleryAllowedObj : true;

        Integer rawPageLimit = call.getInt("pageLimit", 5);
        int pageLimit = Math.max(1, rawPageLimit != null ? rawPageLimit : 5);

        String resultFormatsOption = call.getString("resultFormats", "JPEG");
        String scannerModeOption = call.getString("scannerMode", "FULL");

        int gmsScannerMode = resolveScannerMode(scannerModeOption);
        GmsDocumentScannerOptions.Builder optionsBuilder = new GmsDocumentScannerOptions.Builder()
            .setGalleryImportAllowed(galleryImportAllowed)
            .setPageLimit(pageLimit)
            .setScannerMode(gmsScannerMode);
        applyResultFormats(optionsBuilder, resultFormatsOption);

        this.savedCall = call;
        markScanInFlight(true, true);

        try {
            GmsDocumentScanner scanner = GmsDocumentScanning.getClient(optionsBuilder.build());
            scanner
                .getStartScanIntent(activity)
                .addOnSuccessListener(intentSender -> {
                    try {
                        scannerLauncher.launch(new IntentSenderRequest.Builder(intentSender).build());
                    } catch (Exception launchEx) {
                        this.savedCall = null;
                        markScanInFlight(false, false);
                        String msg = launchEx.getMessage() != null
                            ? launchEx.getMessage()
                            : "No se pudo lanzar la actividad del escáner.";
                        call.reject(msg, "SCAN_START_FAILED");
                    }
                })
                .addOnFailureListener(e -> {
                    this.savedCall = null;
                    markScanInFlight(false, false);
                    String msg = e.getMessage() != null ? e.getMessage() : "No se pudo preparar el escáner.";
                    call.reject(msg, classifyErrorCode(e, "MODULE_NOT_AVAILABLE", "SCAN_START_FAILED"));
                });
        } catch (Exception e) {
            this.savedCall = null;
            markScanInFlight(false, false);
            String msg = e.getMessage() != null ? e.getMessage() : "Error al configurar el escáner.";
            call.reject(msg, classifyErrorCode(e, "MODULE_NOT_AVAILABLE", "SCAN_START_FAILED"));
        }
    }

    @PluginMethod
    public void consumePendingScanResult(PluginCall call) {
        String rawJson;
        synchronized (prefsLock) {
            SharedPreferences prefs = getPrefs();
            rawJson = prefs.getString(KEY_PENDING_RESTORED_RESULT_JSON, null);
            if (rawJson != null) {
                prefs.edit().remove(KEY_PENDING_RESTORED_RESULT_JSON).commit();
            }
        }

        JSObject ret = new JSObject();
        if (rawJson == null || rawJson.trim().isEmpty()) {
            ret.put("result", JSONObject.NULL);
            call.resolve(ret);
            return;
        }

        try {
            JSObject parsed = new JSObject(rawJson);
            long restoredAtMs = parsed.optLong("restoredAtMs", 0L);
            long ageMs = System.currentTimeMillis() - restoredAtMs;
            if (restoredAtMs <= 0L || ageMs > PENDING_RESULT_MAX_AGE_MS) {
                ret.put("result", JSONObject.NULL);
            } else {
                ret.put("result", parsed);
            }
        } catch (Exception e) {
            Logger.warn(TAG, "No se pudo parsear resultado restaurado pendiente: " + e.getMessage());
            ret.put("result", JSONObject.NULL);
        }
        call.resolve(ret);
    }

    private void handleScanActivityResult(ActivityResult activityResult) {
        markScanInFlight(false, false);
        final PluginCall activeCall = this.savedCall;
        this.savedCall = null;

        int resultCode = activityResult.getResultCode();
        Intent data = activityResult.getData();

        if (resultCode == Activity.RESULT_CANCELED) {
            deliverCancelledResult(activeCall);
            return;
        }

        if (resultCode != Activity.RESULT_OK) {
            deliverErrorResult(activeCall, "SCAN_FAILED", "Escaneo fallido. Código de resultado: " + resultCode);
            return;
        }

        if (data == null) {
            deliverErrorResult(activeCall, "SCAN_FAILED", "El escáner finalizó sin devolver datos.");
            return;
        }

        final GmsDocumentScanningResult gmsResult = GmsDocumentScanningResult.fromActivityResultIntent(data);
        if (gmsResult == null) {
            deliverErrorResult(activeCall, "SCAN_FAILED", "No se pudo obtener el resultado del escaneo.");
            return;
        }

        final Context appContext = getContext().getApplicationContext();
        executor.execute(() -> copyAndDeliverScanResult(appContext, gmsResult, activeCall));
    }

    private void copyAndDeliverScanResult(
        Context context,
        GmsDocumentScanningResult gmsResult,
        PluginCall activeCall
    ) {
        List<File> createdFiles = new ArrayList<>();
        try {
            File tmpDir = new File(context.getCacheDir(), TEMP_DIR_NAME);
            if (!tmpDir.exists() && !tmpDir.mkdirs()) {
                throw new IOException("No se pudo crear el directorio temporal " + TEMP_DIR_NAME);
            }

            ContentResolver resolver = context.getContentResolver();
            JSArray scannedImages = new JSArray();

            if (gmsResult.getPages() != null) {
                for (GmsDocumentScanningResult.Page page : gmsResult.getPages()) {
                    Uri srcUri = page.getImageUri();
                    File destFile = createTempFile(tmpDir, "jpg");
                    createdFiles.add(destFile);
                    copyUriToFile(resolver, srcUri, destFile);
                    scannedImages.put(Uri.fromFile(destFile).toString());
                }
            }

            JSObject pdfInfo = null;
            if (gmsResult.getPdf() != null) {
                GmsDocumentScanningResult.Pdf pdf = gmsResult.getPdf();
                File pdfDestFile = createTempFile(tmpDir, "pdf");
                createdFiles.add(pdfDestFile);
                copyUriToFile(resolver, pdf.getUri(), pdfDestFile);

                pdfInfo = new JSObject();
                pdfInfo.put("uri", Uri.fromFile(pdfDestFile).toString());
                pdfInfo.put("pageCount", pdf.getPageCount());
            }

            if (activeCall != null) {
                JSObject ret = new JSObject();
                ret.put("scannedImages", scannedImages);
                if (pdfInfo != null) {
                    ret.put("pdf", pdfInfo);
                }
                activeCall.resolve(ret);
            } else {
                JSObject payload = new JSObject();
                payload.put("status", "ok");
                payload.put("scannedImages", scannedImages);
                if (pdfInfo != null) {
                    payload.put("pdf", pdfInfo);
                }
                payload.put("restoredAtMs", System.currentTimeMillis());
                persistAndNotifyRestoredResult(payload);
            }
        } catch (Exception e) {
            for (File f : createdFiles) {
                if (f.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    f.delete();
                }
            }
            String msg = e.getMessage() != null ? e.getMessage() : "Error guardando los documentos escaneados.";
            deliverErrorResult(activeCall, "SCAN_FAILED", msg);
        }
    }

    private void deliverCancelledResult(PluginCall activeCall) {
        if (activeCall != null) {
            activeCall.reject("Escaneo cancelado por el usuario", "SCAN_CANCELLED");
            return;
        }
        JSObject payload = new JSObject();
        payload.put("status", "cancelled");
        payload.put("restoredAtMs", System.currentTimeMillis());
        persistAndNotifyRestoredResult(payload);
    }

    private void deliverErrorResult(PluginCall activeCall, String code, String message) {
        if (activeCall != null) {
            activeCall.reject(message, code);
            return;
        }
        JSObject payload = new JSObject();
        payload.put("status", "error");
        payload.put("code", code);
        payload.put("message", message);
        payload.put("restoredAtMs", System.currentTimeMillis());
        persistAndNotifyRestoredResult(payload);
    }

    private void persistAndNotifyRestoredResult(JSObject payload) {
        synchronized (prefsLock) {
            getPrefs()
                .edit()
                .putString(KEY_PENDING_RESTORED_RESULT_JSON, payload.toString())
                .commit();
        }
        mainHandler.post(() -> notifyListeners(EVENT_SCAN_RESTORED_RESULT, payload, true));
    }

    private SharedPreferences getPrefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private void markScanInFlight(boolean inFlight, boolean clearPendingRestored) {
        synchronized (prefsLock) {
            SharedPreferences.Editor editor = getPrefs().edit().putBoolean(KEY_SCAN_IN_FLIGHT, inFlight);
            if (clearPendingRestored) {
                editor.remove(KEY_PENDING_RESTORED_RESULT_JSON);
            }
            editor.commit();
        }
    }

    private void unregisterInstallListener() {
        InstallStatusListener listener = this.moduleInstallProgressListener;
        this.moduleInstallProgressListener = null;
        if (listener == null) {
            return;
        }
        try {
            Context context = getContext();
            if (context != null) {
                ModuleInstall.getClient(context).unregisterListener(listener);
            }
        } catch (Exception ignored) {}
    }

    private static boolean isTerminalInstallState(@ModuleInstallStatusUpdate.InstallState int state) {
        return (
            state == ModuleInstallStatusUpdate.InstallState.STATE_COMPLETED ||
            state == ModuleInstallStatusUpdate.InstallState.STATE_CANCELED ||
            state == ModuleInstallStatusUpdate.InstallState.STATE_FAILED
        );
    }

    private static boolean isPlayServicesAvailable(Context context) {
        if (context == null) return false;
        return GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(context) == ConnectionResult.SUCCESS;
    }

    private static int resolveScannerMode(String modeOption) {
        if (modeOption == null) {
            return GmsDocumentScannerOptions.SCANNER_MODE_FULL;
        }
        switch (modeOption.trim().toUpperCase(Locale.ROOT)) {
            case "BASE":
                return GmsDocumentScannerOptions.SCANNER_MODE_BASE;
            case "BASE_WITH_FILTER":
                return GmsDocumentScannerOptions.SCANNER_MODE_BASE_WITH_FILTER;
            case "FULL":
            default:
                return GmsDocumentScannerOptions.SCANNER_MODE_FULL;
        }
    }

    private static void applyResultFormats(GmsDocumentScannerOptions.Builder builder, String formatsOption) {
        if (formatsOption == null) {
            builder.setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG);
            return;
        }
        switch (formatsOption.trim().toUpperCase(Locale.ROOT)) {
            case "PDF":
                builder.setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_PDF);
                break;
            case "JPEG_PDF":
                builder.setResultFormats(
                    GmsDocumentScannerOptions.RESULT_FORMAT_JPEG,
                    GmsDocumentScannerOptions.RESULT_FORMAT_PDF
                );
                break;
            case "JPEG":
            default:
                builder.setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG);
                break;
        }
    }

    private static File createTempFile(File tmpDir, String ext) {
        String shortUuid = UUID.randomUUID().toString().substring(0, 8);
        return new File(tmpDir, "tmp_" + System.currentTimeMillis() + "_" + shortUuid + "." + ext);
    }

    private static void copyUriToFile(ContentResolver resolver, Uri srcUri, File destFile) throws IOException {
        try (InputStream in = resolver.openInputStream(srcUri)) {
            if (in == null) {
                throw new IOException("No se pudo abrir el flujo del URI devuelto por el escáner.");
            }
            try (FileOutputStream out = new FileOutputStream(destFile)) {
                byte[] buffer = new byte[16 * 1024];
                int read;
                while ((read = in.read(buffer)) != -1) {
                    out.write(buffer, 0, read);
                }
                out.getFD().sync();
            }
        }
    }

    private static String classifyErrorCode(
        Throwable error,
        String mlkitUnavailableCode,
        String fallbackCode
    ) {
        if (error instanceof MlKitException) {
            int code = ((MlKitException) error).getErrorCode();
            if (code == MlKitException.UNSUPPORTED) {
                return "UNSUPPORTED";
            }
            if (code == MlKitException.UNAVAILABLE) {
                return mlkitUnavailableCode;
            }
        }
        if (error instanceof ApiException) {
            int statusCode = ((ApiException) error).getStatusCode();
            if (
                statusCode == CommonStatusCodes.API_NOT_CONNECTED ||
                statusCode == CommonStatusCodes.SERVICE_VERSION_UPDATE_REQUIRED ||
                statusCode == CommonStatusCodes.SERVICE_DISABLED ||
                statusCode == CommonStatusCodes.SIGN_IN_REQUIRED
            ) {
                return "PLAY_SERVICES_UNAVAILABLE";
            }
        }
        String msg = error != null && error.getMessage() != null
            ? error.getMessage().toUpperCase(Locale.ROOT)
            : "";
        if (msg.contains("UNSUPPORTED")) {
            return "UNSUPPORTED";
        }
        if (
            "MODULE_NOT_AVAILABLE".equals(mlkitUnavailableCode) &&
            (msg.contains("WAITING FOR THE MODULE") || (msg.contains("MODULE") && msg.contains("NOT AVAILABLE")))
        ) {
            return "MODULE_NOT_AVAILABLE";
        }
        if (msg.contains("PLAY_SERVICES") || msg.contains("API_NOT_CONNECTED") || msg.contains("SERVICE_MISSING")) {
            return "PLAY_SERVICES_UNAVAILABLE";
        }
        return fallbackCode;
    }
}
