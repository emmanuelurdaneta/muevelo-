// Levanta el servidor de Python en un puerto libre. Las pruebas solo le hablan por HTTP, como las apps.
import {spawn} from 'node:child_process';
import path from 'node:path';
const BACK=path.join(import.meta.dirname,'../back');
export async function abrir(opciones={}){
  const p=spawn(process.env.PYTHON??'python3',['-m','pruebas.servidor'],{cwd:BACK,env:{...process.env,OPCIONES:JSON.stringify(opciones)},stdio:['ignore','pipe','inherit']});
  const{puerto}=await new Promise((ok,mal)=>{let t='';p.stdout.on('data',d=>{t+=d;if(t.includes('\n'))ok(JSON.parse(t.split('\n')[0]))});p.once('error',mal);p.once('exit',c=>mal(Error('El servidor no arrancó: '+c)))});
  return{base:'http://127.0.0.1:'+puerto,cerrar:()=>new Promise(ok=>{if(p.exitCode!==null||p.signalCode)return ok();p.once('exit',ok);p.kill('SIGTERM')})}}
