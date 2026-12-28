// Aviso de cookies y formulario de arrepentimiento. El resto de las páginas públicas funciona sin JavaScript.
const $=i=>document.getElementById(i),leido=()=>{try{return localStorage.getItem('aviso-cookies')}catch{return'1'}};
if(!leido()){const d=document.createElement('section');d.id='aviso-cookies';d.setAttribute('aria-label','Aviso de cookies');
  d.innerHTML='<p>No usamos cookies de publicidad ni de seguimiento. Solo guardamos en tu navegador lo necesario para que la app funcione. <a href="/privacidad#cookies">Ver qué guardamos</a></p><button type="button">Entendido</button>';
  d.querySelector('button').addEventListener('click',()=>{localStorage.setItem('aviso-cookies','1');d.remove()});document.body.append(d)}
const f=$('farre');
if(f){$('arkind').addEventListener('change',()=>$('larped').hidden=$('arkind').value==='Baja');
  f.addEventListener('submit',async e=>{e.preventDefault();const b=f.querySelector('button'),m=$('arok');b.disabled=true;m.className='';m.textContent='Enviando…';
    try{const r=await fetch('/api/arrepentimiento',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({kind:$('arkind').value,phone:$('arphone').value,pedido:$('arped').value,detail:$('ardet').value,web:$('arweb').value}),signal:AbortSignal.timeout(15000)}),d=await r.json();
      if(!r.ok)throw Error(d.error);m.textContent=`Recibido. Tu código es ${d.codigo}. Guardalo para seguir el pedido.`;f.reset();$('larped').hidden=false}
    catch(x){m.className='bad';m.textContent=x.name==='Error'?x.message:'No pudimos conectarnos. Revisá internet.'}b.disabled=false})}
