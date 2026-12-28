package ar.fletes.nativo;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import com.google.android.gms.location.ActivityRecognition;
import com.google.android.gms.location.ActivityRecognitionResult;
import com.google.android.gms.location.DetectedActivity;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.NumberFormat;
import java.util.HashSet;
import java.util.Locale;
import java.util.Scanner;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Mientras el chofer está conectado o con un flete, consulta al servidor cada pocos segundos aunque la app no esté a la vista.
 * Avisa los viajes nuevos con una notificación y encima de otras apps, y comparte la ubicación durante el flete.
 */
public class Guardia extends Service implements LocationListener {
    static final String INICIAR = "iniciar", ACTIVIDAD = "actividad";
    private static final String FIJO = "servicio", VIAJES = "viajes";
    private static final int ID_FIJO = 1, ID_VIAJE = 2, CADA = 7;
    private static boolean visible;
    private static Guardia actual;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Set<String> vistos = new HashSet<>();
    private ScheduledExecutorService hilo;
    private Flotante flotante;
    private PowerManager.WakeLock despierto;
    private PendingIntent avisoActividad;
    private volatile String servidor, token;
    private volatile boolean compartir;
    private volatile Boolean seMueve;
    private boolean primera = true, ubicando;
    private String mostrado, estadoFijo = "";
    private long enviada;

    static boolean tiene(Context c, String p) { return ContextCompat.checkSelfPermission(c, p) == PackageManager.PERMISSION_GRANTED; }
    static boolean puedeUbicar(Context c) { return tiene(c, Manifest.permission.ACCESS_FINE_LOCATION) || tiene(c, Manifest.permission.ACCESS_COARSE_LOCATION); }
    static boolean puedeActividad(Context c) { return Build.VERSION.SDK_INT < 29 || tiene(c, "android.permission.ACTIVITY_RECOGNITION"); }

    /** Con la app a la vista no hace falta nada encima. Se llama desde el hilo principal. */
    static void aLaVista(boolean v) {
        visible = v;
        if (actual == null) return;
        if (v) { actual.flotante.ocultarTodo(); actual.mostrado = null; actual.avisos().cancel(ID_VIAJE); } else actual.flotante.mostrarBoton();
    }

    private NotificationManager avisos() { return (NotificationManager) getSystemService(NOTIFICATION_SERVICE); }
    private int icono() { return getResources().getIdentifier("aviso", "drawable", getPackageName()); }

    @Override public void onCreate() {
        super.onCreate();
        actual = this;
        flotante = new Flotante(this, this::abrirApp);
        if (Build.VERSION.SDK_INT >= 26) {
            avisos().createNotificationChannel(new NotificationChannel(FIJO, "Conectado", NotificationManager.IMPORTANCE_LOW));
            NotificationChannel c = new NotificationChannel(VIAJES, "Viajes nuevos", NotificationManager.IMPORTANCE_HIGH);
            c.enableVibration(true); c.setVibrationPattern(new long[] { 0, 400, 200, 400 }); c.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            avisos().createNotificationChannel(c);
        }
        despierto = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "fletes:guardia");
        despierto.setReferenceCounted(false);
    }

    @Override public int onStartCommand(Intent i, int flags, int id) {
        if (i != null && ACTIVIDAD.equals(i.getAction())) { actividad(i); return START_STICKY; }
        SharedPreferences p = getSharedPreferences("guardia", MODE_PRIVATE);
        if (i != null && i.hasExtra("token")) p.edit().putString("servidor", i.getStringExtra("servidor")).putString("token", i.getStringExtra("token")).putBoolean("compartir", i.getBooleanExtra("compartir", false)).apply();
        servidor = p.getString("servidor", null); token = p.getString("token", null); compartir = p.getBoolean("compartir", false);
        // Android pide declarar para qué corre. "location" solo se puede usar si ya dio el permiso y la app está a la vista.
        int tipo = Build.VERSION.SDK_INT >= 34 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE : 0;
        boolean listo = Build.VERSION.SDK_INT >= 29 && i != null && puedeUbicar(this) && alFrente(tipo | ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
        if (!listo && !alFrente(tipo)) { stopSelf(); return START_NOT_STICKY; }
        if (servidor == null || token == null) { stopSelf(); return START_NOT_STICKY; }
        if (!visible) flotante.mostrarBoton();
        despierto.acquire(12 * 3600_000L);
        if (hilo == null) { hilo = Executors.newSingleThreadScheduledExecutor(); hilo.scheduleWithFixedDelay(this::consultar, 0, CADA, TimeUnit.SECONDS); }
        medirActividad();
        return START_STICKY;
    }

    private boolean alFrente(int tipo) {
        try { ServiceCompat.startForeground(this, ID_FIJO, fijo(), tipo); return true; } catch (RuntimeException e) { return false; }
    }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public void onDestroy() {
        if (hilo != null) hilo.shutdownNow();
        ubicar(false); flotante.ocultarTodo(); avisos().cancel(ID_VIAJE);
        if (avisoActividad != null) try { ActivityRecognition.getClient(this).removeActivityUpdates(avisoActividad); } catch (RuntimeException e) { /* sin servicios de Google */ }
        if (despierto.isHeld()) despierto.release();
        actual = null;
        super.onDestroy();
    }

    /* ---- Avisos ---- */

    private Intent intentApp() {
        return getPackageManager().getLaunchIntentForPackage(getPackageName()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra("aviso", true);
    }

    private PendingIntent alTocar() { return PendingIntent.getActivity(this, 0, intentApp(), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE); }

    private void abrirApp() { startActivity(intentApp()); }

    private Notification fijo() {
        return new NotificationCompat.Builder(this, FIJO).setSmallIcon(icono()).setContentTitle("Conectado a Fletes").setContentText(estadoFijo.isEmpty() ? "Te avisamos cuando entre un viaje." : estadoFijo)
            .setContentIntent(alTocar()).setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false).build();
    }

    private void avisar(String clave, String titulo, String detalle) {
        mostrado = clave;
        flotante.mostrarViaje(titulo, detalle);
        avisos().notify(ID_VIAJE, new NotificationCompat.Builder(this, VIAJES).setSmallIcon(icono()).setContentTitle(titulo).setContentText(detalle).setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL).setCategory(NotificationCompat.CATEGORY_CALL).setVisibility(NotificationCompat.VISIBILITY_PUBLIC).setContentIntent(alTocar()).setAutoCancel(true)
            .addAction(0, "Abrir", alTocar()).build());
    }

    /* ---- Servidor (siempre en "hilo") ---- */

    private static class SinSesion extends IOException {}

    private JSONObject llamar(String ruta, JSONObject cuerpo) throws IOException, JSONException {
        HttpURLConnection c = (HttpURLConnection) new URL(servidor + "/api/" + ruta).openConnection();
        try {
            c.setConnectTimeout(8000); c.setReadTimeout(8000); c.setRequestProperty("Authorization", "Bearer " + token);
            if (cuerpo != null) { c.setRequestMethod("POST"); c.setDoOutput(true); c.setRequestProperty("Content-Type", "application/json"); c.getOutputStream().write(cuerpo.toString().getBytes(StandardCharsets.UTF_8)); }
            if (c.getResponseCode() == 401) throw new SinSesion();
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            try (InputStream in = c.getInputStream(); Scanner s = new Scanner(in, "UTF-8").useDelimiter("\\A")) { return new JSONObject(s.hasNext() ? s.next() : "{}"); }
        } finally { c.disconnect(); }
    }

    private void consultar() {
        try { JSONObject d = llamar("aviso", null); ui.post(() -> atender(d)); }
        catch (SinSesion e) { ui.post(this::stopSelf); }
        catch (IOException | JSONException | RuntimeException e) { /* sin conexión: se vuelve a intentar en la próxima vuelta */ }
    }

    private void atender(JSONObject d) {
        if (actual != this) return;
        JSONObject viaje = d.optJSONObject("trip");
        if (!d.optBoolean("available") && viaje == null) { stopSelf(); return; }
        Set<String> hay = new HashSet<>();
        String clave = null, titulo = null, detalle = null;
        JSONArray L = d.optJSONArray("offers"), A = d.optJSONArray("asignados");
        for (int k = 0; L != null && k < L.length(); k++) {
            JSONObject o = L.optJSONObject(k); String id = "p" + o.optInt("id"); hay.add(id);
            if (vistos.add(id)) { clave = id; titulo = "Viaje nuevo: " + NumberFormat.getCurrencyInstance(new Locale("es", "AR")).format(o.optDouble("neto")).replaceAll(",00$", ""); detalle = ruta(o); }
        }
        for (int k = 0; A != null && k < A.length(); k++) {
            JSONObject o = A.optJSONObject(k); String id = "a" + o.optInt("id"); hay.add(id);
            if (vistos.add(id) && !vistos.contains("p" + o.optInt("id"))) { clave = id; titulo = "Te asignaron un viaje"; detalle = ruta(o); }
        }
        // Lo que ya estaba al conectarse se ve en la app; solo se avisa lo que entra después.
        if (clave != null && !primera && !visible) avisar(clave, titulo, detalle);
        else if (mostrado != null && !hay.contains(mostrado)) { mostrado = null; flotante.ocultarViaje(); avisos().cancel(ID_VIAJE); }
        primera = false;
        int paso = viaje == null ? 0 : viaje.optInt("status");
        ubicar(compartir && paso > 0 && !d.optBoolean("simular"));
        String[] P = { "Te avisamos cuando entre un viaje.", "Tenés un viaje aceptado.", "Vas hacia el retiro.", "Cargando.", "Vas hacia la entrega." };
        String nuevo = P[Math.min(paso, 4)] + (seMueve == null ? "" : seMueve ? " En movimiento." : " Detenido.");
        if (!nuevo.equals(estadoFijo)) { estadoFijo = nuevo; avisos().notify(ID_FIJO, fijo()); }
    }

    private static String ruta(JSONObject o) { return "De " + o.optString("from_zone") + " a " + o.optString("to_zone"); }

    /* ---- Ubicación y movimiento ---- */

    @SuppressLint("MissingPermission")
    private void ubicar(boolean si) {
        if (si == ubicando || (si && !puedeUbicar(this))) return;
        LocationManager m = (LocationManager) getSystemService(LOCATION_SERVICE);
        try {
            if (si) for (String p : m.getProviders(true)) { if (!p.equals(LocationManager.PASSIVE_PROVIDER)) m.requestLocationUpdates(p, 10_000, 0, this, Looper.getMainLooper()); }
            else m.removeUpdates(this);
            ubicando = si;
        } catch (RuntimeException e) { /* sin permiso o sin GPS */ }
    }

    @Override public void onLocationChanged(Location l) {
        // Con la app a la vista la manda la propia app.
        if (visible || hilo == null || hilo.isShutdown() || System.currentTimeMillis() - enviada < 10_000 || (l.hasAccuracy() && l.getAccuracy() > 200)) return;
        enviada = System.currentTimeMillis();
        hilo.execute(() -> {
            try { JSONObject b = new JSONObject().put("lat", l.getLatitude()).put("lon", l.getLongitude()); if (seMueve != null) b.put("moving", seMueve.booleanValue()); llamar("ubicacion", b); }
            catch (IOException | JSONException e) { /* va la próxima */ }
        });
    }
    // En Android 10 y anteriores estos métodos no tienen versión por defecto.
    @Override public void onProviderEnabled(String p) {}
    @Override public void onProviderDisabled(String p) {}
    @Override public void onStatusChanged(String p, int s, Bundle b) {}

    @SuppressLint("MissingPermission")
    private void medirActividad() {
        if (avisoActividad != null || !puedeActividad(this)) return;
        avisoActividad = PendingIntent.getService(this, 1, new Intent(this, Guardia.class).setAction(ACTIVIDAD), PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0));
        try { ActivityRecognition.getClient(this).requestActivityUpdates(10_000, avisoActividad); } catch (RuntimeException e) { /* sin servicios de Google */ }
    }

    private void actividad(Intent i) {
        if (hilo == null) { stopSelf(); return; }
        ActivityRecognitionResult r = ActivityRecognitionResult.extractResult(i);
        if (r == null) return;
        DetectedActivity a = r.getMostProbableActivity();
        if (a.getConfidence() < 50 || a.getType() == DetectedActivity.UNKNOWN || a.getType() == DetectedActivity.TILTING) return;
        seMueve = a.getType() != DetectedActivity.STILL;
    }
}
