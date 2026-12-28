import pg from 'pg';
import {createApp,primerAdmin,datosDePrueba,faltaParaPublicar} from './app.js';
const e=process.env;
if(!e.DATABASE_URL){console.error('Falta DATABASE_URL. Mirá .env.example.');process.exit(1)}
const db=new pg.Pool({connectionString:e.DATABASE_URL,ssl:e.DATABASE_SSL==='true'?true:undefined});
db.on('error',err=>console.error('Base de datos:',err.message));
const legales=Object.fromEntries(['TITULAR','CUIT','DOMICILIO','CONTACTO','VIGENCIA','ALOJAMIENTO'].map(k=>[k,e[k]?.trim()]));
const url=e.PUBLIC_URL?.trim()??'',publico=url.startsWith('https://');
if(publico&&e.DATOS_DE_PRUEBA==='true'){console.error('DATOS_DE_PRUEBA crea cuentas con claves conocidas: no se puede usar con PUBLIC_URL.');process.exit(1)}
const app=await createApp(db,{trustProxy:Number(e.TRUST_PROXY)||0,url,legales});
if(publico){const F=await faltaParaPublicar(db,legales);if(F.length){console.error('Antes de publicar:\n- '+F.join('\n- '));process.exit(1)}
  if(!Number(e.TRUST_PROXY))console.error('TRUST_PROXY está en 0: si hay un proxy delante, no se puede forzar https ni frenar abusos por dirección.')}
if(e.ADMIN_PHONE&&e.ADMIN_PASSWORD&&await primerAdmin(db,e.ADMIN_PHONE,e.ADMIN_PASSWORD))console.log('Usuario del backoffice creado.');
if(e.DATOS_DE_PRUEBA==='true'&&await datosDePrueba(db))console.log('Cuentas de prueba creadas.');
const port=Number(e.PORT)||3000;
app.listen(port,()=>console.log('Servidor listo en el puerto '+port));
for(const s of['SIGTERM','SIGINT'])process.on(s,()=>app.close(()=>db.end().then(()=>process.exit(0))));
