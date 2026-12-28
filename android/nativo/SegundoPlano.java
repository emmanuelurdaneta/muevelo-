package ar.fletes.nativo;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/** Lo que la web de la app del chofer le puede pedir al teléfono: permisos y avisos en segundo plano. */
@CapacitorPlugin(name = "SegundoPlano", permissions = {
    @Permission(alias = "ubicacion", strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }),
    @Permission(alias = "actividad", strings = { "android.permission.ACTIVITY_RECOGNITION" }),
    @Permission(alias = "notificaciones", strings = { "android.permission.POST_NOTIFICATIONS" })
})
public class SegundoPlano extends Plugin {
    /** True si la app se abrió tocando un aviso y la web todavía no lo atendió. */
    static volatile boolean desdeAviso;

    private JSObject permisos() {
        JSObject r = new JSObject();
        r.put("ubicacion", Guardia.puedeUbicar(getContext()));
        r.put("actividad", Guardia.puedeActividad(getContext()));
        r.put("notificaciones", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        r.put("encima", Settings.canDrawOverlays(getContext()));
        return r;
    }

    @PluginMethod
    public void estado(PluginCall call) {
        JSObject r = permisos();
        r.put("desdeAviso", desdeAviso);
        desdeAviso = false;
        call.resolve(r);
    }

    /** Pide un permiso. Si Android ya no muestra la pregunta, abre los ajustes de la app. */
    @PluginMethod
    public void pedir(PluginCall call) {
        String cual = call.getString("cual", "");
        if (permisos().optBoolean(cual)) { call.resolve(permisos()); return; }
        if (cual.equals("encima")) { abrir(Settings.ACTION_MANAGE_OVERLAY_PERMISSION); call.resolve(permisos()); return; }
        boolean pregunta = cual.equals("ubicacion") || (cual.equals("actividad") && Build.VERSION.SDK_INT >= 29) || (cual.equals("notificaciones") && Build.VERSION.SDK_INT >= 33);
        if (pregunta && getPermissionState(cual) != PermissionState.DENIED && getPermissionState(cual) != PermissionState.GRANTED) requestPermissionForAlias(cual, call, "respondio");
        else { abrir(Settings.ACTION_APPLICATION_DETAILS_SETTINGS); call.resolve(permisos()); }
    }

    @PermissionCallback
    private void respondio(PluginCall call) { call.resolve(permisos()); }

    @PluginMethod
    public void ajustes(PluginCall call) { abrir(Settings.ACTION_APPLICATION_DETAILS_SETTINGS); call.resolve(); }

    private void abrir(String accion) {
        Intent i = new Intent(accion, Uri.parse("package:" + getContext().getPackageName()));
        try { getActivity().startActivity(i); }
        catch (android.content.ActivityNotFoundException e) { getActivity().startActivity(new Intent(Settings.ACTION_SETTINGS)); }
    }

    /** Empieza a vigilar pedidos nuevos. Solo se puede llamar con la app a la vista. */
    @PluginMethod
    public void iniciar(PluginCall call) {
        Intent i = new Intent(getContext(), Guardia.class).setAction(Guardia.INICIAR)
            .putExtra("servidor", call.getString("servidor")).putExtra("token", call.getString("token")).putExtra("compartir", call.getBoolean("compartir", false));
        try { ContextCompat.startForegroundService(getContext(), i); call.resolve(); }
        catch (RuntimeException e) { call.reject("No se pudo activar el aviso en segundo plano."); }
    }

    @PluginMethod
    public void detener(PluginCall call) { getContext().stopService(new Intent(getContext(), Guardia.class)); call.resolve(); }

    @Override protected void handleOnResume() { Guardia.aLaVista(true); }
    @Override protected void handleOnPause() { Guardia.aLaVista(false); }

    @Override protected void handleOnNewIntent(Intent i) { if (i.getBooleanExtra("aviso", false)) desdeAviso = true; }
    @Override public void load() { Intent i = getActivity().getIntent(); if (i != null && i.getBooleanExtra("aviso", false)) { desdeAviso = true; i.removeExtra("aviso"); } }
}
