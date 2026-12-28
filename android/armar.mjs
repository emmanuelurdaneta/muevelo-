// Prepara los dos proyectos Android a partir de web/.
// Uso: node armar.mjs https://direccion-del-servidor
//      node armar.mjs --prueba   (apps para probar en casa: permiten http y escribir la dirección del servidor)
import {cp,mkdir,rm,writeFile,readFile,access} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
const aqui=import.meta.dirname,prueba=process.argv[2]==='--prueba',
  // 10.0.2.2 es la computadora vista desde el emulador de Android.
  url=new URL(prueba?'http://10.0.2.2:3000':process.argv[2]??'about:blank');
if(!prueba&&url.protocol!=='https:'){console.error('Indicá la dirección https del servidor.');process.exit(1)}
const APPS={cliente:{id:'ar.fletes.cliente',nombre:'Fletes',color:'#0b3b8c'},chofer:{id:'ar.fletes.chofer',nombre:'Fletes Chofer',color:'#0a5a43',nativo:true}};
const ver=JSON.parse(await readFile(path.join(aqui,'package.json'),'utf8')).version;
for(const[k,a]of Object.entries(APPS)){
  const dir=path.join(aqui,k),www=path.join(dir,'www');
  await mkdir(dir,{recursive:true});await rm(www,{recursive:true,force:true});
  for(const p of['comun',k])await cp(path.join(aqui,'../web',p),path.join(www,p),{recursive:true});
  await writeFile(path.join(www,'comun/config.js'),`export const API=${JSON.stringify(url.origin)};\nexport const EDITABLE=${prueba};\n`);
  await writeFile(path.join(www,'index.html'),`<!DOCTYPE html><meta charset="utf-8"><title>${a.nombre}</title><meta http-equiv="refresh" content="0;url=/${k}/index.html">`);
  await writeFile(path.join(dir,'capacitor.config.json'),JSON.stringify({appId:a.id+(prueba?'.prueba':''),appName:a.nombre+(prueba?' (prueba)':''),webDir:'www',appendUserAgent:a.nombre.replace(' ','')+'App/'+ver,...(prueba&&{server:{androidScheme:'http',cleartext:true}})},null,1));
  await writeFile(path.join(dir,'package.json'),await readFile(path.join(aqui,'package.json')));
  const cap=(...x)=>execFileSync(process.execPath,[path.join(aqui,'node_modules/@capacitor/cli/bin/capacitor'),...x],{cwd:dir,stdio:'inherit'});
  await access(path.join(dir,'android')).then(()=>cap('sync','android'),()=>cap('add','android'));
  // Sin copia de seguridad automática: ahí viaja la sesión iniciada.
  const man=path.join(dir,'android/app/src/main/AndroidManifest.xml');
  let xml=(await readFile(man,'utf8')).replace('allowBackup="true"','allowBackup="false"');
  // La app del chofer suma avisos en segundo plano, ubicación y detección de movimiento (ver nativo/).
  if(a.nativo&&!xml.includes('ar.fletes.nativo'))xml=xml.replace('</application>',`    <service android:name="ar.fletes.nativo.Guardia" android:exported="false" android:foregroundServiceType="location|specialUse">
            <property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE" android:value="Avisar viajes nuevos al chofer mientras está conectado" />
        </service>
    </application>`).replace(/    <uses-permission android:name="android.permission.ACCESS_[\s\S]*?(?=<\/manifest>)/,'').replace('</manifest>',['ACCESS_COARSE_LOCATION','ACCESS_FINE_LOCATION','ACTIVITY_RECOGNITION','POST_NOTIFICATIONS','SYSTEM_ALERT_WINDOW','FOREGROUND_SERVICE','FOREGROUND_SERVICE_LOCATION','FOREGROUND_SERVICE_SPECIAL_USE','WAKE_LOCK','VIBRATE']
      .map(p=>`    <uses-permission android:name="android.permission.${p}" />\n`).join('')+'    <uses-feature android:name="android.hardware.location.gps" android:required="false" />\n</manifest>');
  await writeFile(man,xml);
  // Versión: sale de android/package.json. El código sube con cada una para que Android acepte la actualización.
  const java=path.join(dir,'android/app/src/main/java'),id=a.id+(prueba?'.prueba':'');
  if(a.nativo){await cp(path.join(aqui,'nativo'),path.join(java,'ar/fletes/nativo'),{recursive:true});
    await writeFile(path.join(java,...id.split('.'),'MainActivity.java'),`package ${id};\n\nimport android.os.Bundle;\nimport ar.fletes.nativo.SegundoPlano;\nimport com.getcapacitor.BridgeActivity;\n\npublic class MainActivity extends BridgeActivity {\n    @Override public void onCreate(Bundle b) {\n        registerPlugin(SegundoPlano.class);\n        super.onCreate(b);\n    }\n}\n`)}
  const gr=path.join(dir,'android/app/build.gradle'),[x,y,z]=ver.split('.').map(Number);
  let g=await readFile(gr,'utf8');if(a.nativo&&!g.includes('play-services-location'))g=g.replace('dependencies {','dependencies {\n    implementation "com.google.android.gms:play-services-location:21.4.0"');
  await writeFile(gr,g.replace(/versionCode \d+/,`versionCode ${x*10000+y*100+z}`).replace(/versionName "[^"]*"/,`versionName "${ver}"`));
  // Ícono: el mismo camión de la web.
  const res=path.join(dir,'android/app/src/main/res'),v=(n,s)=>writeFile(path.join(res,n),'<?xml version="1.0" encoding="utf-8"?>\n'+s);
  await mkdir(path.join(res,'drawable'),{recursive:true});
  await v('drawable/camion.xml','<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108"><path android:fillColor="#ffffff" android:pathData="M25,38h34v30H25z"/><path android:fillColor="#ff6f59" android:pathData="M62,46h12l9,11v11H62z"/><path android:fillColor="#ffffff" android:strokeColor="'+a.color+'" android:strokeWidth="3" android:pathData="M31,70a7,7 0,1 0,14 0a7,7 0,1 0,-14 0M64,70a7,7 0,1 0,14 0a7,7 0,1 0,-14 0"/></vector>');
  // Silueta para la barra de notificaciones: Android la pinta de un solo color.
  await v('drawable/aviso.xml','<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24"><path android:fillColor="#ffffff" android:pathData="M2,6h12v10H2zM15,9h4l3,4v3h-7zM4,18a2,2 0,1 0,4 0a2,2 0,1 0,-4 0M15,18a2,2 0,1 0,4 0a2,2 0,1 0,-4 0"/></vector>');
  for(const n of['ic_launcher','ic_launcher_round'])await v(`mipmap-anydpi-v26/${n}.xml`,'<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@color/fondo_icono"/><foreground android:drawable="@drawable/camion"/></adaptive-icon>');
  await v('values/fondo_icono.xml',`<resources><color name="fondo_icono">${a.color}</color></resources>`);
}
console.log('Listo. Para compilar: cd <app>/android && ./gradlew assembleDebug');
