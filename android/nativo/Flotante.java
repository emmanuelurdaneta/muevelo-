package ar.fletes.nativo;

import android.content.Context;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.provider.Settings;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Lo que se ve encima de las otras apps: un botón redondo y, cuando entra un viaje, una tarjeta. Se usa solo desde el hilo principal. */
class Flotante {
    private static final int VERDE = Color.rgb(10, 90, 67);
    private final Context ctx;
    private final WindowManager wm;
    private final Runnable abrir;
    private View boton, tarjeta;
    private int x, y;

    Flotante(Context ctx, Runnable abrir) {
        this.ctx = ctx; this.abrir = abrir;
        wm = (WindowManager) ctx.getSystemService(Context.WINDOW_SERVICE);
        x = dp(8); y = dp(180);
    }

    private int dp(int n) { return Math.round(n * ctx.getResources().getDisplayMetrics().density); }

    private static GradientDrawable fondo(int color, int radio) { GradientDrawable d = new GradientDrawable(); d.setColor(color); d.setCornerRadius(radio); return d; }

    private WindowManager.LayoutParams lugar(int ancho, int gravedad) {
        int tipo = Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE;
        WindowManager.LayoutParams p = new WindowManager.LayoutParams(ancho, WindowManager.LayoutParams.WRAP_CONTENT, tipo, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE, PixelFormat.TRANSLUCENT);
        p.gravity = gravedad; return p;
    }

    private boolean poner(View v, WindowManager.LayoutParams p) {
        if (!Settings.canDrawOverlays(ctx)) return false;
        try { wm.addView(v, p); return true; } catch (RuntimeException e) { return false; }
    }

    private void quitar(View v) { if (v != null) try { wm.removeView(v); } catch (IllegalArgumentException e) { /* ya no estaba */ } }

    void mostrarBoton() {
        if (boton != null) return;
        ImageView v = new ImageView(ctx);
        v.setImageResource(ctx.getResources().getIdentifier("camion", "drawable", ctx.getPackageName()));
        v.setBackground(fondo(VERDE, dp(28))); v.setElevation(dp(6)); v.setContentDescription("Abrir Fletes Chofer");
        WindowManager.LayoutParams p = lugar(dp(56), Gravity.TOP | Gravity.START);
        p.height = dp(56); p.x = x; p.y = y;
        int minimo = ViewConfiguration.get(ctx).getScaledTouchSlop();
        v.setOnClickListener(w -> abrir.run());
        v.setOnTouchListener(new View.OnTouchListener() {
            float x0, y0; int px, py; boolean arrastra;
            @Override public boolean onTouch(View w, MotionEvent e) {
                switch (e.getAction()) {
                    case MotionEvent.ACTION_DOWN: x0 = e.getRawX(); y0 = e.getRawY(); px = p.x; py = p.y; arrastra = false; return true;
                    case MotionEvent.ACTION_MOVE:
                        float dx = e.getRawX() - x0, dy = e.getRawY() - y0;
                        if (Math.hypot(dx, dy) > minimo) arrastra = true;
                        if (arrastra && boton != null) { x = p.x = Math.max(0, px + (int) dx); y = p.y = Math.max(0, py + (int) dy); wm.updateViewLayout(w, p); }
                        return true;
                    case MotionEvent.ACTION_UP: if (!arrastra) w.performClick(); return true;
                    default: return false;
                }
            }
        });
        if (poner(v, p)) boton = v;
    }

    private TextView texto(String s, int tam, boolean fuerte) {
        TextView t = new TextView(ctx); t.setText(s); t.setTextSize(tam); t.setTextColor(Color.WHITE);
        if (fuerte) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private Button accion(String s, int color, int letra) {
        Button b = new Button(ctx); b.setText(s); b.setAllCaps(false); b.setTextSize(15); b.setTextColor(letra);
        b.setBackground(fondo(color, dp(20))); b.setMinHeight(dp(48)); b.setMinimumHeight(dp(48)); b.setPadding(dp(18), 0, dp(18), 0); b.setStateListAnimator(null);
        return b;
    }

    /** Devuelve false si no se pudo mostrar. */
    boolean mostrarViaje(String titulo, String detalle) {
        ocultarViaje();
        LinearLayout caja = new LinearLayout(ctx); caja.setOrientation(LinearLayout.VERTICAL);
        caja.setBackground(fondo(VERDE, dp(18))); caja.setPadding(dp(18), dp(14), dp(18), dp(14)); caja.setElevation(dp(8));
        caja.addView(texto(titulo, 18, true)); caja.addView(texto(detalle, 16, false));
        LinearLayout fila = new LinearLayout(ctx); fila.setGravity(Gravity.END); fila.setPadding(0, dp(10), 0, 0);
        Button cerrar = accion("Cerrar", Color.TRANSPARENT, Color.WHITE), ver = accion("Abrir", Color.WHITE, VERDE);
        cerrar.setOnClickListener(v -> ocultarViaje()); ver.setOnClickListener(v -> abrir.run());
        fila.addView(cerrar); fila.addView(ver); caja.addView(fila);
        LinearLayout margen = new LinearLayout(ctx); margen.setPadding(dp(12), dp(12), dp(12), dp(12));
        margen.addView(caja, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        WindowManager.LayoutParams p = lugar(WindowManager.LayoutParams.MATCH_PARENT, Gravity.TOP); p.y = dp(24);
        if (!poner(margen, p)) return false;
        tarjeta = margen; return true;
    }

    void ocultarViaje() { quitar(tarjeta); tarjeta = null; }
    void ocultarTodo() { ocultarViaje(); quitar(boton); boton = null; }
}
