import pg from 'pg';
import {createApp,primerAdmin,datosDePrueba} from './app.js';
const e=process.env;
if(!e.DATABASE_URL){console.error('Falta DATABASE_URL. Mirá .env.example.');process.exit(1)}
const db=new pg.Pool({connectionString:e.DATABASE_URL,ssl:e.DATABASE_SSL==='true'?true:undefined});
db.on('error',err=>console.error('Base de datos:',err.message));
const app=await createApp(db,{trustProxy:Number(e.TRUST_PROXY)||0});
if(e.ADMIN_PHONE&&e.ADMIN_PASSWORD&&await primerAdmin(db,e.ADMIN_PHONE,e.ADMIN_PASSWORD))console.log('Usuario del backoffice creado.');
if(e.DATOS_DE_PRUEBA==='true'&&await datosDePrueba(db))console.log('Cuentas de prueba creadas.');
const port=Number(e.PORT)||3000;
app.listen(port,()=>console.log('Servidor listo en el puerto '+port));
for(const s of['SIGTERM','SIGINT'])process.on(s,()=>app.close(()=>db.end().then(()=>process.exit(0))));
