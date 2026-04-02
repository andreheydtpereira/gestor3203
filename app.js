
const firebaseConfig = {
  apiKey: "AIzaSyCEq8AFWDsJTlJgyGxDP0lKHlpwk-kgjqM",
  authDomain: "gestaopendencias-5a5cc.firebaseapp.com",
  projectId: "gestaopendencias-5a5cc",
  storageBucket: "gestaopendencias-5a5cc.firebasestorage.app",
  messagingSenderId: "657893063824",
  appId: "1:657893063824:web:9c5d960c3cd51011ab6c15",
  measurementId: "G-NT88J740E4"
};

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();

const state = {
  authUser:null, profile:null,
  setores:[], areas:[], maquinas:[], materiais:[], users:[], pendencias:[], tasks:[],
  currentView:"dashboard", pendenciaFilter:{},
  selectedMaterials:[]
};

const el = id => document.getElementById(id);
const toNum = (v,d=0) => Number.isFinite(Number(v)) ? Number(v) : d;
const todayYmd = () => new Date().toISOString().slice(0,10);
const safe = v => String(v ?? "").replace(/[<>&"]/g,m=>({"<":"&lt;",">":"&gt;","&":"&amp;",'"':"&quot;"}[m]));
const slug = v => String(v||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"_").replace(/^_+|_+$/g,"");

function diag(msg){
  const now = new Date().toLocaleTimeString();
  if(el("authDiag")) el("authDiag").textContent = `[${now}] ${msg}`;
  console.log(msg);
}
function authErrorText(err){
  const code = err?.code || "";
  const map = {
    "auth/user-not-found":"Usuário não encontrado no Authentication.",
    "auth/wrong-password":"Senha incorreta.",
    "auth/invalid-email":"Email inválido.",
    "auth/operation-not-allowed":"Login Email/Senha não está ativado no Firebase Authentication.",
    "auth/too-many-requests":"Muitas tentativas. Tente mais tarde.",
    "auth/network-request-failed":"Falha de rede.",
    "permission-denied":"Permissão negada pelo Firestore rules."
  };
  return map[code] || (err?.message || String(err));
}

function isGestorGlobal(){ return (state.profile?.role||"")==="gestor_global"; }
function isGestorSetor(){ return (state.profile?.role||"")==="gestor_setor"; }
function isGestor(){ return isGestorGlobal() || isGestorSetor(); }
function isManutentor(){ return (state.profile?.role||"")==="manutentor"; }
function scopeSetorId(){ return state.profile?.setorPrincipalId || state.profile?.setorId || ""; }
function scopeAreaId(){ return state.profile?.areaPadrinhoId || ""; }

function setAuthTab(tab){
  document.querySelectorAll("[data-auth-tab]").forEach(b=>b.classList.toggle("active", b.dataset.authTab===tab));
  el("paneLogin").classList.toggle("active", tab==="login");
  el("paneRegister").classList.toggle("active", tab==="register");
}
document.querySelectorAll("[data-auth-tab]").forEach(b=>b.addEventListener("click", ()=>setAuthTab(b.dataset.authTab)));

function setScreen(authVisible){
  el("authScreen").classList.toggle("active", authVisible);
  el("appScreen").classList.toggle("active", !authVisible);
}
function setRoleVisibility(){
  document.querySelectorAll(".role-gestor").forEach(n=>n.classList.toggle("hidden", !isGestor()));
}
function setView(view){
  state.currentView = view;
  document.querySelectorAll(".nav-btn").forEach(b=>b.classList.toggle("active", b.dataset.view===view));
  document.querySelectorAll(".view").forEach(v=>v.classList.toggle("active", v.id===`view-${view}`));
  el("viewTitle").textContent = ({
    dashboard:"Dashboard", pendencias:"Pendências", programacao:"Programação",
    estrutura:"Estrutura", usuarios:"Usuários", materiais:"Materiais", teste:"Teste"
  })[view] || "Prometeon";
}
function setMsg(id,msg){ if(el(id)) el(id).textContent = msg; }

async function login(){
  try{
    setMsg("authMsg","Entrando...");
    diag("Tentando autenticar no Firebase Authentication...");
    await auth.signInWithEmailAndPassword(el("loginEmail").value.trim(), el("loginSenha").value);
    diag("Autenticação concluída.");
  }catch(err){
    setMsg("authMsg", authErrorText(err));
    diag(`Falha no login: ${err.code || "sem-codigo"} | ${err.message || err}`);
  }
}
async function registerUser(){
  try{
    const nome = el("regNome").value.trim();
    const email = el("regEmail").value.trim();
    const senha = el("regSenha").value;
    const especialidade = el("regEspecialidade").value.trim();
    if(!nome || !email || !senha){ setMsg("authMsg","Nome, email e senha são obrigatórios."); return; }
    setMsg("authMsg","Criando acesso...");
    diag("Criando usuário no Authentication...");
    const cred = await auth.createUserWithEmailAndPassword(email, senha);
    diag(`Usuário criado no Auth com UID ${cred.user.uid}. Gravando perfil no Firestore...`);
    await db.collection("users").doc(cred.user.uid).set({
      nome, email, role:"manutentor", setorId:"", setorPrincipalId:"", areaPadrinhoId:"",
      especialidade, createdAt: firebase.firestore.FieldValue.serverTimestamp()
    }, {merge:true});
    setMsg("authMsg","Acesso criado.");
    diag("Perfil inicial criado em users/{uid}.");
  }catch(err){
    setMsg("authMsg", authErrorText(err));
    diag(`Falha ao criar acesso: ${err.code || "sem-codigo"} | ${err.message || err}`);
  }
}
async function logout(){ await auth.signOut(); }

function matchesScope(doc){
  if(isGestorGlobal()) return true;
  const setor = doc.setorId || doc.setorPrincipalId || "";
  if(scopeSetorId() && setor && setor !== scopeSetorId()) return false;
  return true;
}

function normalizeTipo(p){
  const tipo = String(p.tipo||"").toLowerCase();
  if(tipo==="seguranca") return "seguranca";
  if(String(p.status||"").toLowerCase()==="nao_concluida") return "nao_concluida";
  if(tipo==="producao") return "producao";
  if(tipo==="qualidade") return "qualidade";
  return "melhoria";
}
function normalizePendencia(id,p){
  return {
    id,
    setorId:p.setorId||"", setorNome:p.setorNome||p.setor||"",
    areaId:p.areaId||"", areaNome:p.areaNome||p.area||"",
    maquinaId:p.maquinaId||p.machineId||"", maquinaNome:p.maquinaNome||p.machine||"",
    atividade:p.atividade||p.title||"",
    tipo:normalizeTipo(p),
    criticidade:(p.criticidade||p.criticality||"baixa").replace("média","media"),
    tempoPreparacao:toNum(p.tempoPreparacao||p.horasPreparacao,0),
    tempoExecucao:toNum(p.tempoExecucao||p.horasExecucao,1),
    quantidadeManutentores:toNum(p.quantidadeManutentores||p.qtdManutentores,1),
    esforco:(p.esforco||p.effort||"leve").replace("médio","medio"),
    descricao:p.descricao||p.note||"",
    materiais:Array.isArray(p.materiais) ? p.materiais : String(p.materiais||"").split(",").map(v=>v.trim()).filter(Boolean),
    status:p.status||"aberta",
    materialStatus:p.materialStatus||"nao_definido",
    createdBy:p.createdBy||"",
    testSeed:!!p.testSeed
  };
}
function normalizeProfile(uid, data){
  return {
    id: uid,
    nome: data?.nome || data?.name || auth.currentUser?.email || "Usuário",
    email: data?.email || auth.currentUser?.email || "",
    role: data?.role || "manutentor",
    setorId: data?.setorId || "",
    setorPrincipalId: data?.setorPrincipalId || data?.setorId || "",
    areaPadrinhoId: data?.areaPadrinhoId || "",
    especialidade: data?.especialidade || "",
    active: data?.active !== false
  };
}
async function loadProfile(uid){
  diag(`Lendo perfil em users/${uid} ...`);
  const ref = db.collection("users").doc(uid);
  const snap = await ref.get();
  if(!snap.exists){
    diag("Perfil não existe. Criando perfil padrão...");
    const profile = normalizeProfile(uid, {});
    await ref.set({
      nome: profile.nome, email: profile.email, role: profile.role,
      setorId: profile.setorId, setorPrincipalId: profile.setorPrincipalId,
      areaPadrinhoId: profile.areaPadrinhoId, especialidade: profile.especialidade,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    }, {merge:true});
    state.profile = profile;
  }else{
    const raw = snap.data();
    state.profile = normalizeProfile(uid, raw);
    const patch = {};
    if(raw.nome === undefined && raw.name !== undefined) patch.nome = raw.name;
    if(raw.setorId === undefined) patch.setorId = state.profile.setorId;
    if(raw.setorPrincipalId === undefined) patch.setorPrincipalId = state.profile.setorPrincipalId;
    if(raw.areaPadrinhoId === undefined) patch.areaPadrinhoId = state.profile.areaPadrinhoId;
    if(raw.especialidade === undefined) patch.especialidade = state.profile.especialidade;
    if(raw.email === undefined) patch.email = state.profile.email;
    if(Object.keys(patch).length){
      diag("Perfil encontrado, mas incompleto. Corrigindo campos padrão automaticamente...");
      await ref.set(patch, {merge:true});
    }
  }
  el("sessionInfo").textContent = `${state.profile.nome||""} • ${state.profile.role||""}`;
  diag(`Perfil carregado com sucesso. Role: ${state.profile.role}`);
}

async function loadCollections(){
  diag("Carregando coleções principais...");
  const names = ["setores","areas","maquinas","materiais","users","pendencias","tasks"];
  const snaps = await Promise.all(names.map(n=>db.collection(n).get()));
  state.setores = snaps[0].docs.map(d=>({id:d.id,...d.data()})).filter(matchesScope);
  state.areas = snaps[1].docs.map(d=>({id:d.id,...d.data()})).filter(matchesScope);
  state.maquinas = snaps[2].docs.map(d=>({id:d.id,...d.data()})).filter(matchesScope);
  state.materiais = snaps[3].docs.map(d=>({id:d.id,...d.data()})).filter(matchesScope);
  state.users = snaps[4].docs.map(d=>({id:d.id,...d.data()})).filter(matchesScope);
  state.pendencias = snaps[5].docs.map(d=>normalizePendencia(d.id,d.data())).filter(matchesScope);
  state.tasks = snaps[6].docs.map(d=>({id:d.id,...d.data()})).filter(matchesScope);
  fillBaseSelectors();
  fillTechnicalFilter();
  renderMaterialsDatalist();
  renderAll();
  diag("Coleções carregadas.");
}

function fillSelect(node, items, placeholder="Selecione", valueKey="id", textKey="nome"){
  if(!node) return;
  const current = node.value;
  node.innerHTML = `<option value="">${placeholder}</option>` + items.map(i=>`<option value="${safe(i[valueKey])}">${safe(i[textKey])}</option>`).join("");
  if(items.some(i=>String(i[valueKey])===String(current))) node.value = current;
}
function fillBaseSelectors(){
  const setores = isGestorGlobal() ? state.setores : state.setores.filter(s=>!scopeSetorId() || s.id===scopeSetorId());
  fillSelect(el("pSetor"), setores);
  fillSelect(el("areaSetor"), setores);
  fillSelect(el("maqSetor"), setores);
  if(!isGestorGlobal() && scopeSetorId()){
    ["pSetor","areaSetor","maqSetor"].forEach(id=>{ if(el(id)) el(id).value = scopeSetorId(); });
  }
  fillAreaSelectors(); fillMachineSelectors();
}
function fillAreaSelectors(){
  const setorPend = el("pSetor")?.value || scopeSetorId();
  fillSelect(el("pArea"), state.areas.filter(a=>!setorPend || a.setorId===setorPend));
  const setorMaq = el("maqSetor")?.value || scopeSetorId();
  fillSelect(el("maqArea"), state.areas.filter(a=>!setorMaq || a.setorId===setorMaq));
  if(isManutentor() && scopeAreaId() && el("pArea")) el("pArea").value = scopeAreaId();
}
function fillMachineSelectors(){
  const setorId = el("pSetor")?.value || scopeSetorId();
  const areaId = el("pArea")?.value || scopeAreaId();
  fillSelect(el("pMaquina"), state.maquinas.filter(m=>(!setorId || m.setorId===setorId) && (!areaId || m.areaId===areaId)));
}
function fillTechnicalFilter(){
  const opts = [...new Set(state.users.filter(u=>u.role==="manutentor").map(u=>u.especialidade||"").filter(Boolean))].sort();
  el("technicalFilter").innerHTML = `<option value="">todos</option>` + opts.map(v=>`<option value="${safe(v)}">${safe(v)}</option>`).join("");
}

// smart material
function renderMaterialsDatalist(){
  const dl = el("materiaisDatalist");
  dl.innerHTML = state.materiais.slice(0,500).map(m=>`<option value="${safe(`${getMaterialCode(m)} - ${getMaterialDesc(m)}`)}"></option>`).join("");
}
function searchMaterials(term){
  const q = String(term||"").trim().toLowerCase();
  if(!q) return [];
  return state.materiais.map(m=>({
    ...m,
    score:(String(m.codigo||"").toLowerCase().includes(q)?5:0)+(String(m.descricao||"").toLowerCase().includes(q)?3:0)+(String(m.descricao||"").toLowerCase().startsWith(q)?2:0)
  })).filter(m=>m.score>0).sort((a,b)=>b.score-a.score || String(a.descricao||"").localeCompare(String(b.descricao||""),"pt-BR")).slice(0,8);
}
function addSelectedMaterial(id){
  const mat = state.materiais.find(m=>m.id===id);
  if(!mat) return;
  const codigo = getMaterialCode(mat);
  const descricao = getMaterialDesc(mat);
  const key = `${codigo}|${descricao}`;
  if(state.selectedMaterials.some(m=>`${m.codigo || ""}|${m.descricao || ""}`===key)) return;
  state.selectedMaterials.push({codigo, descricao, quantidade:1});
  renderSelectedMaterials();
}
function removeSelectedMaterial(idx){ state.selectedMaterials.splice(idx,1); renderSelectedMaterials(); }
window.removeSelectedMaterial = removeSelectedMaterial;
window.adjustMaterialQty = function(idx,delta){
  const current = state.selectedMaterials[idx]; if(!current) return;
  current.quantidade = Math.max(1, toNum(current.quantidade,1)+delta); renderSelectedMaterials();
}
window.addSmartMaterial = function(id){ addSelectedMaterial(id); };
function renderSelectedMaterials(){
  el("selectedMaterials").innerHTML = state.selectedMaterials.map((m,idx)=>`
    <div class="chip">
      <div>${safe(m.codigo || "-")} • ${safe(m.descricao || "-")} • qtd ${safe(String(m.quantidade || 1))}</div>
      <div class="row">
        <button class="small secondary" onclick="window.adjustMaterialQty(${idx},-1)">-</button>
        <button class="small secondary" onclick="window.adjustMaterialQty(${idx},1)">+</button>
        <button class="small danger" onclick="removeSelectedMaterial(${idx})">x</button>
      </div>
    </div>
  `).join("") || `<div class="muted">Nenhum material selecionado.</div>`;
}
function renderMaterialSuggestions(term){
  const results = searchMaterials(term);
  el("smartMaterialSuggestions").innerHTML = results.map(m=>`
    <div class="item">
      <strong>${safe(getMaterialCode(m))}</strong>
      <div class="helper-text">${safe(getMaterialDesc(m))}</div>
      <div class="row mt"><button class="small" onclick="window.addSmartMaterial('${safe(m.id)}')">Adicionar</button></div>
    </div>
  `).join("") || `<div class="helper-text">Sem sugestões.</div>`;
}

// motor 30.4
function prioridadeBase(p){
  if(p.tipo==="seguranca") return 50000;
  if(p.tipo==="nao_concluida" || String(p.status).toLowerCase()==="nao_concluida") return 40000;
  if(p.tipo==="producao") return 30000;
  if(p.tipo==="qualidade") return 20000;
  return 10000;
}
function criticidadeBonus(v){ if(v==="alta") return 3000; if(v==="media") return 2000; return 1000; }
function materialBonus(v){ return String(v).toLowerCase()==="material_separado" ? 100 : 0; }
function prioridadeScore(p){ return prioridadeBase(p) + criticidadeBonus(p.criticidade) + materialBonus(p.materialStatus); }
function pendenciaHoras(p){ return toNum(p.tempoPreparacao) + toNum(p.tempoExecucao); }
function pendenciaText(p){ return [p.atividade,p.descricao,p.maquinaNome,p.areaNome,p.setorNome].join(" ").toLowerCase(); }
function buildTeam(setorId){
  return state.users.filter(u=>u.role==="manutentor").filter(u=>u.setorPrincipalId===setorId).map(u=>({
    id:u.id, nome:u.nome, setorId:u.setorPrincipalId, areaPadrinhoId:u.areaPadrinhoId||"",
    especialidade:(u.especialidade||"").toLowerCase(),
    totalHoras:0, horasManha:0, horasTarde:0, pesadoHoje:0, cargaScore:0
  })).sort((a,b)=>a.nome.localeCompare(b.nome,"pt-BR"));
}
function canFitMaintainer(m, horas, esforco){
  if(m.totalHoras + horas > 7) return false;
  if(esforco==="pesado" && m.pesadoHoje >= 1) return false;
  const manhaLivre = Math.max(0, 4 - m.horasManha);
  const tardeLivre = Math.max(0, 3 - m.horasTarde);
  return (manhaLivre + tardeLivre) >= horas;
}
function allocateHours(m, horas){
  let remaining = horas, slot = "";
  const manhaLivre = Math.max(0, 4 - m.horasManha);
  const tardeLivre = Math.max(0, 3 - m.horasTarde);
  if(manhaLivre >= remaining){ m.horasManha += remaining; slot = "manha"; remaining = 0; }
  else if(tardeLivre >= remaining){ m.horasTarde += remaining; slot = "tarde"; remaining = 0; }
  else{
    const useM = Math.min(manhaLivre, remaining); m.horasManha += useM; remaining -= useM;
    const useT = Math.min(tardeLivre, remaining); m.horasTarde += useT; remaining -= useT;
    slot = "dia_completo";
  }
  m.totalHoras = m.horasManha + m.horasTarde;
  return slot;
}
function candidateScore(m,p,text){
  let score = 0;
  if(m.areaPadrinhoId && p.areaId && m.areaPadrinhoId===p.areaId) score += 10000;
  if(m.especialidade && text.includes(m.especialidade)) score += 1500;
  score -= m.totalHoras * 200;
  score -= m.cargaScore * 5;
  score -= m.pesadoHoje * 1000;
  score += Math.max(0, 4 - m.horasManha) * 15;
  score += Math.max(0, 3 - m.horasTarde) * 15;
  return score;
}
function chooseCandidateForPendencia(p, team, excludedIds=[], technicalFilter=""){
  const horas = pendenciaHoras(p);
  const text = pendenciaText(p);
  let candidates = team.filter(m=>!excludedIds.includes(m.id)).filter(m=>canFitMaintainer(m, horas, p.esforco));
  if(technicalFilter){
    const tf = technicalFilter.toLowerCase();
    const filtered = candidates.filter(m=>String(m.especialidade||"").toLowerCase()===tf);
    if(filtered.length) candidates = filtered;
  }
  if(!candidates.length) return null;
  candidates.sort((a,b)=>{
    const diff = candidateScore(b,p,text) - candidateScore(a,p,text);
    if(diff!==0) return diff;
    return a.nome.localeCompare(b.nome,"pt-BR");
  });
  return candidates[0];
}
function registerAssignment(m,p,horas){
  m.cargaScore += horas * (p.esforco==="pesado" ? 4 : p.esforco==="medio" ? 2 : 1);
  if(p.esforco==="pesado") m.pesadoHoje += 1;
}
function distributeForDate(dateYmd, technicalFilter=""){
  const results = [];
  const pendencias = state.pendencias.filter(p=>["aberta","nao_concluida","aguardando_material","programada","pausada"].includes(String(p.status).toLowerCase())).slice().sort((a,b)=>{
    const diff = prioridadeScore(b)-prioridadeScore(a);
    if(diff!==0) return diff;
    return a.atividade.localeCompare(b.atividade,"pt-BR");
  });
  const bySetor = {};
  pendencias.forEach(p=>{ if(!bySetor[p.setorId]) bySetor[p.setorId]=[]; bySetor[p.setorId].push(p); });
  Object.keys(bySetor).forEach(setorId=>{
    const team = buildTeam(setorId);
    const setorPendencias = bySetor[setorId];
    for(const p of setorPendencias){
      const horas = pendenciaHoras(p); if(horas<=0) continue;
      const m1 = chooseCandidateForPendencia(p, team, [], technicalFilter); if(!m1) continue;
      const slot1 = allocateHours(m1, horas); registerAssignment(m1,p,horas);
      results.push({manutentorId:m1.id, manutentorNome:m1.nome, pendenciaId:p.id, data:dateYmd, slot:slot1, totalHoras:horas, esforco:p.esforco, status:"programado", setorId:p.setorId, areaId:p.areaId, sourcePriority:prioridadeScore(p)});
      if(toNum(p.quantidadeManutentores,1)===2){
        const m2 = chooseCandidateForPendencia(p, team, [m1.id], technicalFilter);
        if(m2){
          const slot2 = allocateHours(m2, horas); registerAssignment(m2,p,horas);
          results.push({manutentorId:m2.id, manutentorNome:m2.nome, pendenciaId:p.id, data:dateYmd, slot:slot2, totalHoras:horas, esforco:p.esforco, status:"programado", setorId:p.setorId, areaId:p.areaId, sourcePriority:prioridadeScore(p)});
        }
      }
    }
  });
  return results;
}
function forecastWeekMaterials(startYmd, technicalFilter=""){
  const out = {};
  const base = new Date(startYmd + "T00:00:00");
  for(let i=0;i<5;i++){
    const d = new Date(base); d.setDate(base.getDate()+i);
    const dateYmd = d.toISOString().slice(0,10);
    const tasks = distributeForDate(dateYmd, technicalFilter);
    const pendMap = Object.fromEntries(state.pendencias.map(p=>[p.id,p]));
    tasks.forEach(t=>{
      const p = pendMap[t.pendenciaId];
      (p?.materiais || []).forEach(m=>{
        const key = typeof m === "string" ? m : `${m.codigo || ""} ${m.descricao || ""}`.trim();
        if(!key) return;
        out[key] = (out[key] || 0) + (typeof m === "object" ? toNum(m.quantidade,1) : 1);
      });
    });
  }
  return out;
}

// renders
function renderDashboard(){
  const pend = state.pendencias.filter(matchesScope);
  const tasksHoje = state.tasks.filter(t=>t.data===todayYmd() && matchesScope(t));
  el("kpiPendencias").textContent = String(pend.length);
  el("kpiSeguranca").textContent = String(pend.filter(p=>p.tipo==="seguranca").length);
  el("kpiNaoConcluidas").textContent = String(pend.filter(p=>String(p.status).toLowerCase()==="nao_concluida").length);
  el("kpiHoje").textContent = String(tasksHoje.length);
  el("dashboardResumo").innerHTML = `<div class="item">Setores: ${safe(String(state.setores.length))}</div><div class="item">Áreas: ${safe(String(state.areas.length))}</div><div class="item">Máquinas: ${safe(String(state.maquinas.length))}</div><div class="item">Materiais: ${safe(String(state.materiais.length))}</div>`;
  const people = isGestor() ? state.users.filter(u=>u.role==="manutentor").slice(0,8) : state.users.filter(u=>u.id===state.profile.id);
  el("dashboardEquipe").innerHTML = people.map(u=>{
    const tasks = state.tasks.filter(t=>t.manutentorId===u.id && t.data===todayYmd());
    const horas = tasks.reduce((s,t)=>s+toNum(t.totalHoras),0);
    const pct = Math.min(100, (horas/7)*100);
    return `<div class="item"><strong>${safe(u.nome||"-")}</strong><div class="muted">${safe(u.especialidade||"-")} • ${tasks.length} task(s) • ${horas.toFixed(1)}h</div><div class="progress"><span style="width:${pct}%"></span></div></div>`;
  }).join("") || `<div class="item">Sem dados.</div>`;
}
function renderPendencias(){
  const f = state.pendenciaFilter || {};
  let rows = state.pendencias.filter(matchesScope);
  if(f.status) rows = rows.filter(p=>p.status===f.status);
  if(f.tipo) rows = rows.filter(p=>p.tipo===f.tipo);
  if(f.criticidade) rows = rows.filter(p=>p.criticidade===f.criticidade);
  rows.sort((a,b)=>prioridadeScore(b)-prioridadeScore(a));
  el("listaPendencias").innerHTML = rows.map(p=>`
    <div class="item">
      <strong>${safe(p.atividade)}</strong>
      <div class="muted">${safe(p.setorNome||p.setorId)} • ${safe(p.areaNome||p.areaId)} • ${safe(p.maquinaNome||p.maquinaId)}</div>
      <div class="row">
        <span class="badge ${p.tipo==='seguranca' ? 'badge-danger' : ''}">${safe(p.tipo)}</span>
        <span class="badge ${p.criticidade==='alta' ? 'badge-warn' : ''}">${safe(p.criticidade)}</span>
        <span class="badge">${safe(p.status)}</span>
        <span class="badge">${safe(p.materialStatus)}</span>
        <span class="badge">${safe(p.esforco)}</span>
      </div>
      <div class="muted">Prep: ${safe(String(p.tempoPreparacao))}h • Exec: ${safe(String(p.tempoExecucao))}h • Pessoas: ${safe(String(p.quantidadeManutentores))}</div>
      <div class="muted">${safe(p.descricao)}</div>
      <div class="muted">Materiais: ${safe((p.materiais||[]).map(m=>typeof m==='string'?m:`${m.codigo||''} ${m.descricao||''} x${m.quantidade||1}`).join(", ") || "-")}</div>
      <div class="row mt">
        <button class="small secondary" onclick="updatePendenciaStatus('${p.id}','em_atendimento')">Em atendimento</button>
        <button class="small secondary" onclick="updatePendenciaStatus('${p.id}','nao_concluida')">Não concluída</button>
        <button class="small secondary" onclick="updatePendenciaStatus('${p.id}','concluida')">Concluir</button>
        <button class="small secondary" onclick="updatePendenciaStatus('${p.id}','pausada')">Pausar</button>
      </div>
    </div>
  `).join("") || `<div class="item">Nenhuma pendência.</div>`;
}
function renderTasks(){
  const date = el("programDate").value || todayYmd();
  const tf = el("technicalFilter").value || "";
  let rows = isGestor() ? state.tasks.filter(t=>t.data===date && matchesScope(t)) : state.tasks.filter(t=>t.data===date && t.manutentorId===state.profile.id);
  if(tf){
    const allowedIds = new Set(state.users.filter(u=>String(u.especialidade||"").toLowerCase()===tf.toLowerCase()).map(u=>u.id));
    rows = rows.filter(t=>allowedIds.has(t.manutentorId));
  }
  const pendMap = Object.fromEntries(state.pendencias.map(p=>[p.id,p]));
  const grouped = {};
  rows.forEach(t=>{ const k=t.manutentorNome||t.manutentorId; if(!grouped[k]) grouped[k]=[]; grouped[k].push(t); });
  el("programResumo").innerHTML = Object.entries(grouped).map(([nome,items])=>{
    const horas = items.reduce((s,i)=>s+toNum(i.totalHoras),0);
    return `<div class="item"><strong>${safe(nome)}</strong><div class="muted">${items.length} task(s) • ${horas.toFixed(1)}h</div></div>`;
  }).join("") || `<div class="item">Sem tasks na data.</div>`;
  const forecast = forecastWeekMaterials(el("programDate").value || todayYmd(), tf);
  el("weekMaterialsResumo").innerHTML = Object.entries(forecast).sort((a,b)=>b[1]-a[1]).map(([m,q])=>`<div class="item">${safe(m)}<div class="muted">Uso previsto: ${safe(String(q))}</div></div>`).join("") || `<div class="item">Sem previsão.</div>`;
  el("listaTasks").innerHTML = rows.map(t=>{
    const p = pendMap[t.pendenciaId] || {};
    return `<div class="item"><strong>${safe(t.manutentorNome||"-")}</strong><div class="muted">${safe(p.atividade||t.pendenciaId)}</div><div class="muted">${safe(t.slot||"-")} • ${safe(String(t.totalHoras||0))}h • ${safe(t.esforco||"-")}</div><div class="muted">${safe(p.setorNome||p.setorId||"-")} • ${safe(p.areaNome||p.areaId||"-")} • ${safe(p.maquinaNome||p.maquinaId||"-")}</div><div class="row mt"><button class="small secondary" onclick="updateTaskStatus('${t.id}','em_atendimento')">Em atendimento</button><button class="small secondary" onclick="updateTaskStatus('${t.id}','concluida')">Concluir</button><button class="small secondary" onclick="updateTaskStatus('${t.id}','pausada')">Pausar</button></div></div>`;
  }).join("") || `<div class="item">Sem tasks.</div>`;
}
function renderEstrutura(){
  fillBaseSelectors();
  el("listaSetores").innerHTML = state.setores.map(s=>`<div class="item">${safe(s.nome||s.id)}</div>`).join("") || `<div class="item">Sem setores.</div>`;
  el("listaAreas").innerHTML = state.areas.map(a=>`<div class="item">${safe(a.nome||a.id)}<div class="muted">${safe(a.setorId||"-")}</div></div>`).join("") || `<div class="item">Sem áreas.</div>`;
  el("listaMaquinas").innerHTML = state.maquinas.map(m=>`<div class="item">${safe(m.nome||m.id)}<div class="muted">${safe(m.setorId||"-")} • ${safe(m.areaId||"-")}</div></div>`).join("") || `<div class="item">Sem máquinas.</div>`;
}
function renderUsers(){
  el("listaUsuarios").innerHTML = state.users.map(u=>`
    <div class="item">
      <strong>${safe(u.nome||u.name||"-")}</strong>
      <div class="muted">${safe(u.email||"-")}</div>
      <div class="muted">${safe(u.role||"-")} • Setor: ${safe(u.setorPrincipalId||u.setorId||"-")} • Área padrinho: ${safe(u.areaPadrinhoId||"-")} • Esp.: ${safe(u.especialidade||"-")}</div>
      ${isGestor() ? `<div class="row mt"><select id="role_${safe(u.id)}"><option value="manutentor" ${u.role==="manutentor" ? "selected" : ""}>manutentor</option><option value="gestor_setor" ${u.role==="gestor_setor" ? "selected" : ""}>gestor_setor</option>${isGestorGlobal() ? `<option value="gestor_global" ${u.role==="gestor_global" ? "selected" : ""}>gestor_global</option>` : ""}</select><select id="setor_${safe(u.id)}"><option value="">Sem setor</option>${state.setores.map(s=>`<option value="${safe(s.id)}" ${u.setorPrincipalId===s.id ? "selected" : ""}>${safe(s.nome)}</option>`).join("")}</select><select id="area_${safe(u.id)}"><option value="">Sem área padrinho</option>${state.areas.filter(a=>!u.setorPrincipalId || a.setorId===u.setorPrincipalId).map(a=>`<option value="${safe(a.id)}" ${u.areaPadrinhoId===a.id ? "selected" : ""}>${safe(a.nome)}</option>`).join("")}</select><button class="small" onclick="saveUserScope('${u.id}')">Salvar usuário</button></div>` : ""}
    </div>
  `).join("") || `<div class="item">Sem usuários.</div>`;
}
function getMaterialCode(m){
  return m?.codigo || m?.code || m?.cod || m?.materialCodigo || m?.id || "-";
}
function getMaterialDesc(m){
  return m?.descricao || m?.description || m?.desc || m?.nome || m?.materialNome || "Sem descrição";
}
function renderMateriais(){
  const q = String(el("materialsSearch")?.value || "").toLowerCase().trim();
  let rows = state.materiais.slice();
  if(q){
    rows = rows.filter(m=>
      String(getMaterialCode(m)).toLowerCase().includes(q) ||
      String(getMaterialDesc(m)).toLowerCase().includes(q)
    );
  }
  el("listaMateriais").innerHTML = rows.map(m=>`
    <div class="item">
      <strong>${safe(getMaterialCode(m))}</strong>
      <div class="helper-text">${safe(getMaterialDesc(m))}</div>
    </div>
  `).join("") || `<div class="item">Sem materiais.</div>`;
}
function renderAll(){
  setRoleVisibility(); renderDashboard(); renderPendencias(); renderTasks(); renderEstrutura(); renderUsers(); renderMateriais(); renderSelectedMaterials(); renderCarouselLiveData();
}

// CRUD and ops
function pendenciaPayload(){
  const setorId = el("pSetor").value || scopeSetorId();
  const areaId = el("pArea").value || scopeAreaId();
  const maquinaId = el("pMaquina").value;
  const setor = state.setores.find(s=>s.id===setorId);
  const area = state.areas.find(a=>a.id===areaId);
  const maq = state.maquinas.find(m=>m.id===maquinaId);
  return {
    setorId, setorNome:setor?.nome||"", areaId, areaNome:area?.nome||"", maquinaId, maquinaNome:maq?.nome||"",
    atividade:el("pAtividade").value.trim(), tipo:el("pTipo").value, criticidade:el("pCriticidade").value,
    tempoPreparacao:toNum(el("pTempoPreparacao").value,0), tempoExecucao:toNum(el("pTempoExecucao").value,1),
    quantidadeManutentores:toNum(el("pQuantidadeManutentores").value,1), esforco:el("pEsforco").value,
    descricao:el("pDescricao").value.trim(),
    materiais: state.selectedMaterials.map(m=>({codigo:m.codigo, descricao:m.descricao, quantidade:m.quantidade})),
    status:el("pStatus").value, materialStatus:el("pMaterialStatus").value, createdBy:state.profile.id,
    createdAt:firebase.firestore.FieldValue.serverTimestamp()
  };
}
async function savePendencia(){
  try{
    const payload = pendenciaPayload();
    if(!payload.setorId || !payload.areaId || !payload.maquinaId || !payload.atividade){ setMsg("pendenciaMsg","Setor, área, máquina e atividade são obrigatórios."); return; }
    await db.collection("pendencias").add(payload);
    state.selectedMaterials = []; renderSelectedMaterials(); if(el("materialQuickSearch")) el("materialQuickSearch").value = ""; if(el("taskMaterialSearch")) el("taskMaterialSearch").value = "";
    setMsg("pendenciaMsg","Pendência salva."); await loadCollections();
  }catch(err){ setMsg("pendenciaMsg", err.message || String(err)); }
}
async function updatePendenciaStatus(id,status){
  try{
    await db.collection("pendencias").doc(id).update({status});
    await loadCollections();
  }catch(err){ alert(err.message || String(err)); }
}
window.updatePendenciaStatus = updatePendenciaStatus;

async function updateTaskStatus(id,status){
  try{
    const ref = db.collection("tasks").doc(id);
    const snap = await ref.get();
    if(!snap.exists) return;
    const task = {id:snap.id, ...snap.data()};
    await ref.update({status});
    if(status === "concluida" && task.pendenciaId){
      await db.collection("pendencias").doc(task.pendenciaId).set({status:"concluida"}, {merge:true});
    }
    if((status === "pausada" || status === "nao_concluida") && task.pendenciaId){
      await db.collection("pendencias").doc(task.pendenciaId).set({status:"nao_concluida"}, {merge:true});
    }
    await loadCollections();
  }catch(err){ alert(err.message || String(err)); }
}
window.updateTaskStatus = updateTaskStatus;

async function gerarDia(){
  try{
    const date = el("programDate").value || todayYmd();
    const tf = el("technicalFilter").value || "";
    setMsg("programMsg","Gerando dia...");
    const tasks = distributeForDate(date, tf);
    const batch = db.batch();
    const existing = await db.collection("tasks").where("data","==",date).get();
    existing.docs.forEach(doc=>{ if(matchesScope(doc.data())) batch.delete(doc.ref); });
    tasks.forEach(t=>batch.set(db.collection("tasks").doc(), t));
    tasks.forEach(t=>{ if(t.pendenciaId) batch.set(db.collection("pendencias").doc(t.pendenciaId), {status:"programada"}, {merge:true}); });
    await batch.commit();
    setMsg("programMsg", `Dia gerado com ${tasks.length} task(s).`);
    await loadCollections();
  }catch(err){ setMsg("programMsg", err.message || String(err)); }
}
async function gerarSemana(){
  try{
    const tf = el("technicalFilter").value || "";
    setMsg("programMsg","Gerando semana...");
    const start = new Date((el("programDate").value || todayYmd()) + "T00:00:00");
    for(let i=0;i<5;i++){
      const d = new Date(start); d.setDate(start.getDate()+i);
      const ymd = d.toISOString().slice(0,10);
      const tasks = distributeForDate(ymd, tf);
      const batch = db.batch();
      const existing = await db.collection("tasks").where("data","==",ymd).get();
      existing.docs.forEach(doc=>{ if(matchesScope(doc.data())) batch.delete(doc.ref); });
      tasks.forEach(t=>batch.set(db.collection("tasks").doc(), t));
      await batch.commit();
    }
    setMsg("programMsg","Semana gerada.");
    await loadCollections();
  }catch(err){ setMsg("programMsg", err.message || String(err)); }
}
async function reprocessarNaoConcluidas(){
  try{
    setMsg("programMsg","Reprocessando pendências não concluídas...");
    const snap = await db.collection("pendencias").where("status","==","nao_concluida").get();
    if(snap.empty){ setMsg("programMsg","Nenhuma pendência não concluída para reprocessar."); return; }
    const batch = db.batch();
    snap.docs.forEach(doc=>batch.set(doc.ref, {status:"aberta"}, {merge:true}));
    await batch.commit();
    setMsg("programMsg","Pendências não concluídas recolocadas como abertas para nova programação.");
    await loadCollections();
  }catch(err){ setMsg("programMsg", err.message || String(err)); }
}
async function saveUserScope(uid){
  try{
    const role = el(`role_${uid}`).value;
    const setorPrincipalId = el(`setor_${uid}`).value || "";
    const areaPadrinhoId = el(`area_${uid}`).value || "";
    await db.collection("users").doc(uid).set({role, setorPrincipalId, setorId:setorPrincipalId, areaPadrinhoId}, {merge:true});
    await loadCollections();
  }catch(err){ alert(err.message || String(err)); }
}
window.saveUserScope = saveUserScope;
async function saveSetor(){ const nome = el("setorNome").value.trim(); if(!nome) return; const id = slug(nome); await db.collection("setores").doc(id).set({nome,setorId:id,createdAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true}); el("setorNome").value = ""; await loadCollections(); }
async function saveArea(){ const setorId = el("areaSetor").value || scopeSetorId(); const nome = el("areaNome").value.trim(); if(!setorId || !nome) return; const id = slug(`${setorId}_${nome}`); await db.collection("areas").doc(id).set({nome,setorId,createdAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true}); el("areaNome").value = ""; await loadCollections(); }
async function saveMaquina(){ const setorId = el("maqSetor").value || scopeSetorId(); const areaId = el("maqArea").value; const nome = el("maqNome").value.trim(); if(!setorId || !areaId || !nome) return; const id = slug(`${areaId}_${nome}`); await db.collection("maquinas").doc(id).set({nome,setorId,areaId,createdAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true}); el("maqNome").value = ""; await loadCollections(); }
async function saveMaterial(){
  const codigo = el("matCodigo").value.trim();
  const descricao = el("matDescricao").value.trim();
  if(!codigo || !descricao) return;
  await db.collection("materiais").doc(slug(codigo)).set({
    codigo, code:codigo,
    descricao, nome:descricao,
    setorId:scopeSetorId()||"",
    createdAt:firebase.firestore.FieldValue.serverTimestamp()
  }, {merge:true});
  el("matCodigo").value = "";
  el("matDescricao").value = "";
  await loadCollections();
}
async function importCsv(){
  const file = el("matCsv").files[0];
  if(!file) return;
  const text = await file.text();
  const lines = text.split(/\r?\n/).filter(v=>v.trim().length);
  const batch = db.batch();

  let headerMap = null;
  const normalizeHeader = h => String(h||"").trim().toLowerCase();

  lines.forEach((rawLine, idx)=>{
    const parts = rawLine.split(",").map(v=>v.trim());
    if(!parts.length) return;

    if(idx===0){
      const headers = parts.map(normalizeHeader);
      const hasHeader = headers.some(h=>["codigo","code","cod","descricao","descrição","description","nome"].includes(h));
      if(hasHeader){
        headerMap = {
          codigo: headers.findIndex(h=>["codigo","code","cod"].includes(h)),
          descricao: headers.findIndex(h=>["descricao","descrição","description","nome"].includes(h))
        };
        return;
      }
    }

    let codigo = "";
    let descricao = "";

    if(headerMap){
      codigo = parts[headerMap.codigo] || "";
      descricao = parts[headerMap.descricao] || "";
    }else{
      codigo = parts[0] || "";
      descricao = parts.slice(1).join(",").trim() || "";
    }

    if(!codigo) return;
    if(!descricao) descricao = "Sem descrição";

    batch.set(db.collection("materiais").doc(slug(codigo)), {
      codigo, code:codigo,
      descricao, nome:descricao,
      setorId:scopeSetorId()||"",
      createdAt:firebase.firestore.FieldValue.serverTimestamp()
    }, {merge:true});
  });

  await batch.commit();
  await loadCollections();
}
async function carregarTeste(){
  try{
    setMsg("testeMsg","Carregando teste...");
    const batch = db.batch();
    const setorId = scopeSetorId() || "upgr"; const setorNome = "UPGR";
    batch.set(db.collection("setores").doc(setorId), {nome:setorNome,setorId,testSeed:true}, {merge:true});
    ["cortadeiras","frisos","confeccao"].forEach(a=>batch.set(db.collection("areas").doc(a), {nome:a.toUpperCase(),setorId,testSeed:true}, {merge:true}));
    [["ctb1","CTB1","cortadeiras"],["ctb2","CTB2","cortadeiras"],["tst1","TST1","frisos"],["lcg1","LCG1","confeccao"]].forEach(([id,nome,areaId])=>batch.set(db.collection("maquinas").doc(id), {nome,setorId,areaId,testSeed:true}, {merge:true}));
    [["PARM8","Parafuso M8"],["ROL6204","Rolamento 6204"],["ARRM8","Arruela M8"],["PORM8","Porca M8"]].forEach(([codigo,descricao])=>batch.set(db.collection("materiais").doc(slug(codigo)), {codigo,code:codigo,descricao,nome:descricao,setorId,testSeed:true}, {merge:true}));
    const pends = [
      {atividade:"Troca de proteção de segurança", tipo:"seguranca", criticidade:"alta", areaId:"cortadeiras", maquinaId:"ctb1", maquinaNome:"CTB1", esforco:"medio"},
      {atividade:"Ajuste de sensor produção", tipo:"producao", criticidade:"alta", areaId:"cortadeiras", maquinaId:"ctb2", maquinaNome:"CTB2", esforco:"leve"},
      {atividade:"Revisão de qualidade guia", tipo:"qualidade", criticidade:"media", areaId:"frisos", maquinaId:"tst1", maquinaNome:"TST1", esforco:"leve"},
      {atividade:"Substituição de conjunto pesado", tipo:"melhoria", criticidade:"alta", areaId:"confeccao", maquinaId:"lcg1", maquinaNome:"LCG1", esforco:"pesado"},
      {atividade:"Pendência parada dia anterior", tipo:"melhoria", criticidade:"alta", areaId:"cortadeiras", maquinaId:"ctb1", maquinaNome:"CTB1", esforco:"leve", status:"nao_concluida"}
    ];
    pends.forEach((p,idx)=>batch.set(db.collection("pendencias").doc(`teste_pend_${idx+1}`), {
      setorId,setorNome, areaId:p.areaId, areaNome:p.areaId.toUpperCase(), maquinaId:p.maquinaId, maquinaNome:p.maquinaNome,
      atividade:p.atividade, tipo:p.tipo, criticidade:p.criticidade, tempoPreparacao:0.5, tempoExecucao:2, quantidadeManutentores: idx===3 ? 2 : 1, esforco:p.esforco,
      descricao:"Dado de teste", materiais:[{codigo:"PARM8",descricao:"Parafuso M8",quantidade:4},{codigo:"ROL6204",descricao:"Rolamento 6204",quantidade:1}],
      status:p.status || "aberta", materialStatus:"material_separado", createdBy:"testSeed", testSeed:true
    }, {merge:true}));
    await batch.commit();
    setMsg("testeMsg","Teste carregado.");
    await loadCollections();
  }catch(err){ setMsg("testeMsg", err.message || String(err)); }
}
async function removerTeste(){
  try{
    setMsg("testeMsg","Removendo teste...");
    for(const col of ["pendencias","maquinas","areas","setores","tasks","materiais"]){
      const snap = await db.collection(col).where("testSeed","==",true).get();
      if(snap.empty) continue;
      const batch = db.batch(); snap.docs.forEach(doc=>batch.delete(doc.ref)); await batch.commit();
    }
    setMsg("testeMsg","Teste removido.");
    await loadCollections();
  }catch(err){ setMsg("testeMsg", err.message || String(err)); }
}

function bindEvents(){
  el("btnLogin").addEventListener("click", login);
  el("btnRegister").addEventListener("click", registerUser);
  el("btnLogout").addEventListener("click", logout);
  el("btnRefresh").addEventListener("click", loadCollections);
  document.querySelectorAll(".nav-btn").forEach(b=>b.addEventListener("click", ()=>setView(b.dataset.view)));
  ["pSetor","areaSetor","maqSetor"].forEach(id=>el(id)?.addEventListener("change", ()=>{ fillAreaSelectors(); fillMachineSelectors(); }));
  el("pArea").addEventListener("change", fillMachineSelectors);
  el("btnSalvarPendencia").addEventListener("click", savePendencia);
  el("btnAplicarFiltros").addEventListener("click", ()=>{ state.pendenciaFilter = {status:el("fStatus").value, tipo:el("fTipo").value, criticidade:el("fCriticidade").value}; renderPendencias(); });
  el("btnLimparFiltros").addEventListener("click", ()=>{ state.pendenciaFilter = {}; ["fStatus","fTipo","fCriticidade"].forEach(id=>el(id).value=""); renderPendencias(); });
  el("programDate").value = todayYmd();
  el("btnGerarDia").addEventListener("click", gerarDia);
  el("btnGerarSemana").addEventListener("click", gerarSemana);
  el("btnReprocessarNaoConcluidas").addEventListener("click", reprocessarNaoConcluidas);
  el("btnVerMeuDia").addEventListener("click", renderTasks);
  el("technicalFilter").addEventListener("change", renderTasks);
  el("btnSalvarSetor").addEventListener("click", saveSetor);
  el("btnSalvarArea").addEventListener("click", saveArea);
  el("btnSalvarMaquina").addEventListener("click", saveMaquina);
  el("btnSalvarMaterial").addEventListener("click", saveMaterial);
  el("btnImportarCsv").addEventListener("click", importCsv);
  el("materialsSearch").addEventListener("input", renderMateriais);
  el("materialQuickSearch")?.addEventListener("input", e=>renderMaterialSuggestions(e.target.value));
  el("btnCarregarTeste").addEventListener("click", carregarTeste);
  el("btnRemoverTeste").addEventListener("click", removerTeste);
  document.querySelectorAll("[data-kpi]").forEach(card=>card.addEventListener("click", ()=>{ setView("pendencias"); const k = card.dataset.kpi; if(k==="seguranca") state.pendenciaFilter = {tipo:"seguranca"}; else if(k==="nao_concluida") state.pendenciaFilter = {status:"nao_concluida"}; else state.pendenciaFilter = {}; renderPendencias(); }));
}

auth.onAuthStateChanged(async user=>{
  state.authUser = user;
  if(!user){
    diag("Sem sessão ativa.");
    state.profile = null;
    setScreen(true);
    return;
  }
  try{
    diag(`Sessão detectada. UID ${user.uid}`);
    await loadProfile(user.uid);
    await loadCollections();
    setScreen(false);
    setView("dashboard");
  }catch(err){
    setMsg("authMsg", authErrorText(err));
    diag(`Falha ao iniciar app após login: ${err.code || "sem-codigo"} | ${err.message || err}`);
    setScreen(true);
  }
});

bindEvents();


// ===== 30.4.9 RESTAURAÇÃO DO BLOCO ANTIGO DE MATERIAIS =====
function materialLegacyCode(m){
  return m?.codigo || m?.code || m?.cod || m?.materialCodigo || m?.id || "-";
}
function materialLegacyName(m){
  return m?.descricao || m?.nome || m?.description || m?.desc || m?.materialNome || "Sem descrição";
}
function materialLegacyCategory(m){
  return m?.categoria || m?.category || m?.grupo || inferLegacyMaterialCategory(m);
}
function inferLegacyMaterialCategory(m){
  const t = `${materialLegacyName(m)} ${materialLegacyCode(m)}`.toLowerCase();
  if(t.includes("rol")) return "Rolamentos";
  if(t.includes("paraf")) return "Parafusos";
  if(t.includes("porca")) return "Porcas";
  if(t.includes("o-ring") || t.includes("oring")) return "O-rings";
  if(t.includes("retentor")) return "Retentores";
  if(t.includes("correia")) return "Correias";
  if(t.includes("polia")) return "Polias";
  if(t.includes("válvula") || t.includes("valvula")) return "Válvulas";
  if(t.includes("sensor")) return "Sensores";
  if(t.includes("relé") || t.includes("rele")) return "Relés";
  if(t.includes("resist")) return "Resistências";
  return "Outros";
}
function materialLegacyUnit(m){
  return m?.unidade || m?.unit || "PC";
}
function materialLegacyMeta(m){
  const parts = [];
  const cat = materialLegacyCategory(m);
  if(cat) parts.push(cat);
  const tipo = m?.tipo || m?.subtipo || m?.cabeca || "";
  const rosca = m?.rosca || m?.thread || m?.bitola || "";
  const diamInt = m?.diametroInterno || m?.diInterno || "";
  const diamExt = m?.diametroExterno || m?.deExterno || m?.diametro || "";
  const largura = m?.largura || "";
  const comprimento = m?.comprimento || m?.length || m?.comp || "";
  const perfil = m?.perfil || "";
  const material = m?.material || "";
  if(tipo) parts.push(tipo);
  if(rosca) parts.push(rosca);
  if(diamInt) parts.push(`DI ${diamInt}`);
  if(diamExt) parts.push(`DE ${diamExt}`);
  if(largura) parts.push(`Larg ${largura}`);
  if(comprimento) parts.push(`Comp ${comprimento}`);
  if(perfil) parts.push(perfil);
  if(material) parts.push(material);
  return parts.join(" • ");
}
function materialLegacyFilterConfig(category){
  const cat = String(category || "");
  if(cat === "Parafusos"){
    return [
      {key:"tipo", label:"Tipo", type:"select", options:["Todos"]},
      {key:"rosca", label:"Rosca", type:"text", placeholder:"M8, NC 3/8, W 1/2"},
      {key:"diametro", label:"Diâmetro", type:"text"},
      {key:"comprimento", label:"Comprimento", type:"text"},
    ];
  }
  if(cat === "Rolamentos"){
    return [
      {key:"diametroInterno", label:"Diâmetro interno", type:"text"},
      {key:"diametroExterno", label:"Diâmetro externo", type:"text"},
      {key:"largura", label:"Largura", type:"text"},
    ];
  }
  if(cat === "O-rings" || cat === "Retentores"){
    return [
      {key:"diametroInterno", label:"Diâmetro interno", type:"text"},
      {key:"diametroExterno", label:"Diâmetro externo", type:"text"},
      {key:"perfil", label:"Perfil", type:"text"},
      {key:"material", label:"Material", type:"text"},
    ];
  }
  if(cat === "Correias"){
    return [
      {key:"tipo", label:"Tipo", type:"text"},
      {key:"comprimento", label:"Comprimento", type:"text"},
      {key:"perfil", label:"Perfil", type:"text"},
    ];
  }
  return [];
}
function fillTaskMaterialCategories(){
  const sel = el("taskMaterialCategorySelect");
  if(!sel) return;
  const current = sel.value;
  const counts = {};
  state.materiais.forEach(m=>{
    const c = materialLegacyCategory(m);
    counts[c] = (counts[c] || 0) + 1;
  });
  const order = ["Todos", ...Object.keys(counts).sort((a,b)=>a.localeCompare(b,"pt-BR"))];
  sel.innerHTML = order.map(cat=>{
    if(cat === "Todos") return `<option value="">Todos (${state.materiais.length})</option>`;
    return `<option value="${safe(cat)}">${safe(cat)} (${counts[cat] || 0})</option>`;
  }).join("");
  if(current && counts[current]) sel.value = current;
}
function renderTaskMaterialTechFilters(){
  const box = el("taskMaterialTechFilters");
  if(!box) return;
  const category = el("taskMaterialCategorySelect")?.value || "";
  const config = materialLegacyFilterConfig(category);
  if(!config.length){
    box.innerHTML = `<div class="helper-text">Nenhum filtro técnico específico para esta categoria.</div>`;
    return;
  }
  box.innerHTML = config.map(f=>{
    if(f.type === "select"){
      const options = ["Todos", ...[...new Set(state.materiais
        .filter(m=>!category || materialLegacyCategory(m)===category)
        .map(m=>String(m?.tipo || m?.subtipo || m?.cabeca || "").trim())
        .filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR"))];
      return `<label>${safe(f.label)}</label>
              <select id="taskFilter_${safe(f.key)}">${options.map(o=>`<option value="${o === "Todos" ? "" : safe(o)}">${safe(o)}</option>`).join("")}</select>`;
    }
    return `<label>${safe(f.label)}</label><input id="taskFilter_${safe(f.key)}" type="text" placeholder="${safe(f.placeholder || "")}" />`;
  }).join("");
}
function getTaskMaterialFilters(){
  const category = el("taskMaterialCategorySelect")?.value || "";
  const config = materialLegacyFilterConfig(category);
  const out = {};
  config.forEach(f=>{
    out[f.key] = String(el(`taskFilter_${f.key}`)?.value || "").trim().toLowerCase();
  });
  return out;
}
function searchTaskMaterialsLegacy(){
  const q = String(el("taskMaterialSearch")?.value || "").trim().toLowerCase();
  const category = el("taskMaterialCategorySelect")?.value || "";
  const filters = getTaskMaterialFilters();
  let rows = state.materiais.slice();

  if(category) rows = rows.filter(m=>materialLegacyCategory(m) === category);

  Object.entries(filters).forEach(([k,v])=>{
    if(!v) return;
    rows = rows.filter(m=>{
      const map = {
        tipo: String(m?.tipo || m?.subtipo || m?.cabeca || "").toLowerCase(),
        rosca: String(m?.rosca || m?.thread || m?.bitola || "").toLowerCase(),
        diametro: String(m?.diametro || m?.diametroExterno || m?.deExterno || "").toLowerCase(),
        comprimento: String(m?.comprimento || m?.length || m?.comp || "").toLowerCase(),
        diametroInterno: String(m?.diametroInterno || m?.diInterno || "").toLowerCase(),
        diametroExterno: String(m?.diametroExterno || m?.deExterno || m?.diametro || "").toLowerCase(),
        largura: String(m?.largura || "").toLowerCase(),
        perfil: String(m?.perfil || "").toLowerCase(),
        material: String(m?.material || "").toLowerCase(),
      };
      return map[k]?.includes(v);
    });
  });

  if(!q) return rows.slice(0, 40);

  const tokens = q.split(/\s+/).filter(Boolean);
  return rows.map(m=>{
    const code = String(materialLegacyCode(m)).toLowerCase();
    const name = String(materialLegacyName(m)).toLowerCase();
    const cat = String(materialLegacyCategory(m)).toLowerCase();
    let score = 0;
    if(code.includes(q)) score += 8;
    if(name.includes(q)) score += 6;
    if(cat.includes(q)) score += 4;
    if(name.startsWith(q)) score += 2;
    tokens.forEach(t=>{
      if(code.includes(t)) score += 2;
      if(name.includes(t)) score += 2;
      if(cat.includes(t)) score += 1;
    });
    return {...m, _score:score};
  }).filter(m=>m._score>0).sort((a,b)=>b._score-a._score || String(materialLegacyName(a)).localeCompare(String(materialLegacyName(b)),"pt-BR")).slice(0,40);
}
function renderTaskMaterialResults(){
  const box = el("taskMaterialSearchResults");
  if(!box) return;
  const rows = searchTaskMaterialsLegacy();
  box.innerHTML = rows.map(m=>`
    <div class="item" onclick="window.pickTaskMaterial('${safe(m.id)}')">
      <strong>${safe(materialLegacyCode(m))}</strong>
      <div>${safe(materialLegacyName(m))}</div>
      <div class="helper-text">${safe(materialLegacyUnit(m))} • ${safe(materialLegacyMeta(m))}</div>
    </div>
  `).join("") || `<div class="helper-text">Nenhum material encontrado.</div>`;
}
function syncTaskMaterialSelect(){
  const sel = el("taskMaterialSelect");
  if(!sel) return;
  const current = sel.value;
  sel.innerHTML = `<option value="">Nenhum material selecionado</option>` + state.selectedMaterials.map((m,idx)=>
    `<option value="${idx}">${safe(m.codigo || "-")} • ${safe(m.descricao || "-")}</option>`
  ).join("");
  if(current && state.selectedMaterials[Number(current)]) sel.value = current;
}
window.pickTaskMaterial = function(id){
  const mat = state.materiais.find(m=>m.id===id);
  if(!mat) return;
  el("taskMaterialPicked").textContent = `${materialLegacyCode(mat)} • ${materialLegacyName(mat)}`;
  el("taskMaterialSelect").innerHTML = `<option value="${safe(id)}">${safe(materialLegacyCode(mat))} • ${safe(materialLegacyName(mat))}</option>`;
}
function addTaskMaterialDraft(){
  const selectedId = el("taskMaterialSelect")?.value || "";
  const qty = Math.max(1, Number(el("taskMaterialQty")?.value || 1));
  if(!selectedId) return;
  const mat = state.materiais.find(m=>m.id===selectedId);
  if(!mat) return;
  const codigo = materialLegacyCode(mat);
  const descricao = materialLegacyName(mat);
  if(state.selectedMaterials.some(m=>String(m.codigo)===String(codigo) && String(m.descricao)===String(descricao))){
    return;
  }
  state.selectedMaterials.push({
    codigo, descricao,
    categoria: materialLegacyCategory(mat),
    quantidade: qty
  });
  renderTaskMaterialDraftList();
  renderSelectedMaterials();
  syncTaskMaterialSelect();
}
function clearTaskMaterialDrafts(){
  state.selectedMaterials = [];
  renderTaskMaterialDraftList();
  renderSelectedMaterials();
  syncTaskMaterialSelect();
  if(el("taskMaterialSelect")) el("taskMaterialSelect").innerHTML = `<option value="">Nenhum material selecionado</option>`;
  if(el("taskMaterialPicked")) el("taskMaterialPicked").textContent = "⬇ Toque em um material para selecionar";
}
function renderTaskMaterialDraftList(){
  const box = el("taskMaterialDraftList");
  if(!box) return;
  box.innerHTML = state.selectedMaterials.map((m,idx)=>`
    <div class="chip">
      <div>${safe(m.codigo)} • ${safe(m.descricao)}${m.categoria ? " • " + safe(m.categoria) : ""} • qtd ${safe(String(m.quantidade || 1))}</div>
      <div class="row">
        <button class="small danger" onclick="removeSelectedMaterial(${idx})">x</button>
      </div>
    </div>
  `).join("") || `<div class="helper-text">Nenhum material selecionado.</div>`;
}
const __origRemoveSelectedMaterial3049 = removeSelectedMaterial;
removeSelectedMaterial = function(idx){
  __origRemoveSelectedMaterial3049(idx);
  renderTaskMaterialDraftList();
  syncTaskMaterialSelect();
}
const __origLoadCollections3049 = loadCollections;
loadCollections = async function(){
  await __origLoadCollections3049();
  fillTaskMaterialCategories();
  renderTaskMaterialTechFilters();
  renderTaskMaterialResults();
  renderTaskMaterialDraftList();
  syncTaskMaterialSelect();
}
setTimeout(() => {
  fillTaskMaterialCategories();
  renderTaskMaterialTechFilters();
  renderTaskMaterialResults();
  renderTaskMaterialDraftList();
  syncTaskMaterialSelect();

  el("taskMaterialSearch")?.addEventListener("input", renderTaskMaterialResults);
  el("taskMaterialCategorySelect")?.addEventListener("change", ()=>{
    renderTaskMaterialTechFilters();
    renderTaskMaterialResults();
  });
  el("btnToggleTaskFilters")?.addEventListener("click", ()=>{
    el("taskMaterialTechFiltersWrap")?.classList.toggle("hidden");
  });
  el("btnApplyTaskMaterialFilters")?.addEventListener("click", renderTaskMaterialResults);
  el("btnClearTaskMaterialFilters")?.addEventListener("click", ()=>{
    const wrap = el("taskMaterialTechFilters");
    wrap?.querySelectorAll("input,select").forEach(n=>n.value="");
    renderTaskMaterialResults();
  });
  el("btnAddTaskMaterial")?.addEventListener("click", addTaskMaterialDraft);
  el("btnClearTaskMaterials")?.addEventListener("click", clearTaskMaterialDrafts);
}, 0);


// ===== 30.4.9.2 GUARDAS DE LOGIN =====
renderSelectedMaterials = function(){
  const html = state.selectedMaterials.map((m,idx)=>`
    <div class="chip">
      <div>${safe(m.codigo || "-")} • ${safe(m.descricao || "-")}${m.categoria ? " • " + safe(m.categoria) : ""} • qtd ${safe(String(m.quantidade || 1))}</div>
      <div class="row">
        <button class="small secondary" onclick="window.adjustMaterialQty(${idx},-1)">-</button>
        <button class="small secondary" onclick="window.adjustMaterialQty(${idx},1)">+</button>
        <button class="small danger" onclick="removeSelectedMaterial(${idx})">x</button>
      </div>
    </div>
  `).join("") || `<div class="helper-text">Nenhum material selecionado.</div>`;
  const legacyBox = el("selectedMaterials");
  const draftBox = el("taskMaterialDraftList");
  if(legacyBox) legacyBox.innerHTML = html;
  if(draftBox) draftBox.innerHTML = html;
};

const __origRenderAll30492 = renderAll;
renderAll = function(){
  try{
    __origRenderAll30492();
  }catch(e){
    const msg = String(e && e.message || e || "");
    if(msg.includes("innerHTML")){
      try{
        renderDashboard();
        renderPendencias();
        renderTasks();
        renderEstrutura();
        renderUsers();
        renderMateriais();
        renderSelectedMaterials();
      }catch(e2){
        throw e2;
      }
    }else{
      throw e;
    }
  }
};


// ===== 30.4.9.4 CARGA FORÇADA DE MATERIAIS =====
async function ensureTaskMaterialsReady(){
  try{
    if(!Array.isArray(state.materiais) || state.materiais.length === 0){
      const snap = await db.collection("materiais").get();
      state.materiais = snap.docs.map(d=>({id:d.id,...d.data()})).filter(matchesScope);
    }
    fillTaskMaterialCategories();
    renderTaskMaterialTechFilters();
    renderTaskMaterialResults();
    renderTaskMaterialDraftList();
    syncTaskMaterialSelect();
  }catch(e){
    console.error(e);
  }
}
const __origSetView30494 = setView;
setView = function(view){
  __origSetView30494(view);
  if(view === "pendencias"){
    setTimeout(()=>{ ensureTaskMaterialsReady(); }, 0);
    setTimeout(()=>{ ensureTaskMaterialsReady(); }, 300);
  }
};
const __origLoadCollections30494 = loadCollections;
loadCollections = async function(){
  await __origLoadCollections30494();
  await ensureTaskMaterialsReady();
};


// ===== 30.4.10 MOTOR ANTIGO DE MATERIAIS COMPATÍVEL =====
function matNormCode(m){
  return String(m?.codigo || m?.code || m?.cod || m?.materialCodigo || m?.sku || m?.id || "-").trim();
}
function matNormName(m){
  return String(m?.nome || m?.descricao || m?.description || m?.desc || m?.materialNome || "Sem descrição").trim();
}
function matNormUnit(m){
  return String(m?.unidade || m?.unit || m?.um || "UN").trim();
}
function matInferCategory(text){
  const t = String(text || "").toLowerCase();
  if(t.includes("rol")) return "Rolamentos";
  if(t.includes("paraf")) return "Parafusos";
  if(t.includes("porca")) return "Porcas";
  if(t.includes("o-ring") || t.includes("oring")) return "O-rings";
  if(t.includes("retentor")) return "Retentores";
  if(t.includes("correia")) return "Correias";
  if(t.includes("polia")) return "Polias";
  if(t.includes("válvula") || t.includes("valvula")) return "Válvulas";
  if(t.includes("sensor")) return "Sensores";
  if(t.includes("relé") || t.includes("rele")) return "Relés";
  if(t.includes("resist")) return "Resistências";
  return "Outros";
}
function matNormCategory(m){
  return String(m?.categoria || m?.category || m?.grupo || matInferCategory(`${matNormCode(m)} ${matNormName(m)}`)).trim();
}
function matMetaValue(m, keys){
  for(const k of keys){
    if(m && m[k] !== undefined && m[k] !== null && String(m[k]).trim() !== "") return String(m[k]).trim();
  }
  return "";
}
function matTechnical(m){
  return {
    tipo: matMetaValue(m, ["tipo","subtipo","cabeca","headType"]),
    rosca: matMetaValue(m, ["rosca","thread","bitola"]),
    diametro: matMetaValue(m, ["diametro","diameter"]),
    comprimento: matMetaValue(m, ["comprimento","length","comp"]),
    diametroInterno: matMetaValue(m, ["diametroInterno","diInterno"]),
    diametroExterno: matMetaValue(m, ["diametroExterno","deExterno"]),
    largura: matMetaValue(m, ["largura"]),
    perfil: matMetaValue(m, ["perfil"]),
    material: matMetaValue(m, ["material"])
  };
}
function normalizeMaterialsForLegacyEngine(){
  state._legacyMaterials = (state.materiais || []).map(m => {
    const t = matTechnical(m);
    return {
      ...m,
      codigo: matNormCode(m),
      nome: matNormName(m),
      categoria: matNormCategory(m),
      unidade: matNormUnit(m),
      tipo: t.tipo,
      rosca: t.rosca,
      diametro: t.diametro,
      comprimento: t.comprimento,
      diametroInterno: t.diametroInterno,
      diametroExterno: t.diametroExterno,
      largura: t.largura,
      perfil: t.perfil,
      material: t.material
    };
  });
}
function legacyMaterialsRows(){
  return Array.isArray(state._legacyMaterials) ? state._legacyMaterials : [];
}
function renderTaskMaterialCategorySelect30410(){
  const sel = el("taskMaterialCategorySelect");
  if(!sel) return;
  normalizeMaterialsForLegacyEngine();
  const rows = legacyMaterialsRows();
  const counts = {};
  rows.forEach(m => {
    counts[m.categoria] = (counts[m.categoria] || 0) + 1;
  });
  const ordered = Object.keys(counts).sort((a,b)=>a.localeCompare(b,"pt-BR"));
  const current = sel.value;
  sel.innerHTML = `<option value="">Todos (${rows.length})</option>` + ordered.map(cat => `<option value="${safe(cat)}">${safe(cat)} (${counts[cat] || 0})</option>`).join("");
  if(current && counts[current]) sel.value = current;
}
function configByCategory30410(category){
  const cat = String(category || "");
  if(cat === "Parafusos"){
    return [
      {key:"tipo", label:"Tipo", kind:"select"},
      {key:"rosca", label:"Rosca", kind:"text", placeholder:"M8, NC 3/8, W 1/2"},
      {key:"diametro", label:"Diâmetro", kind:"text"},
      {key:"comprimento", label:"Comprimento", kind:"text"}
    ];
  }
  if(cat === "Rolamentos"){
    return [
      {key:"diametroInterno", label:"Diâmetro interno", kind:"text"},
      {key:"diametroExterno", label:"Diâmetro externo", kind:"text"},
      {key:"largura", label:"Largura", kind:"text"}
    ];
  }
  if(cat === "O-rings" || cat === "Retentores"){
    return [
      {key:"diametroInterno", label:"Diâmetro interno", kind:"text"},
      {key:"diametroExterno", label:"Diâmetro externo", kind:"text"},
      {key:"perfil", label:"Perfil", kind:"text"},
      {key:"material", label:"Material", kind:"text"}
    ];
  }
  if(cat === "Correias"){
    return [
      {key:"tipo", label:"Tipo", kind:"text"},
      {key:"comprimento", label:"Comprimento", kind:"text"},
      {key:"perfil", label:"Perfil", kind:"text"}
    ];
  }
  return [];
}
function renderTaskMaterialTechFilters30410(){
  const wrap = el("taskMaterialTechFilters");
  if(!wrap) return;
  normalizeMaterialsForLegacyEngine();
  const category = el("taskMaterialCategorySelect")?.value || "";
  const config = configByCategory30410(category);
  if(!config.length){
    wrap.innerHTML = `<div class="helper-text">Nenhum filtro técnico específico para esta categoria.</div>`;
    return;
  }
  wrap.innerHTML = config.map(f => {
    if(f.kind === "select"){
      const opts = [...new Set(legacyMaterialsRows().filter(m => !category || m.categoria === category).map(m => String(m[f.key] || "").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
      return `<label>${safe(f.label)}</label><select id="taskFilter_${safe(f.key)}"><option value="">Todos</option>${opts.map(v => `<option value="${safe(v)}">${safe(v)}</option>`).join("")}</select>`;
    }
    return `<label>${safe(f.label)}</label><input id="taskFilter_${safe(f.key)}" type="text" placeholder="${safe(f.placeholder || "")}" />`;
  }).join("");
}
function getTechnicalFilters30410(){
  const category = el("taskMaterialCategorySelect")?.value || "";
  const config = configByCategory30410(category);
  const out = {};
  config.forEach(f => out[f.key] = String(el(`taskFilter_${f.key}`)?.value || "").trim().toLowerCase());
  return out;
}
function searchLegacyMaterials30410(){
  normalizeMaterialsForLegacyEngine();
  let rows = legacyMaterialsRows().slice();
  const q = String(el("taskMaterialSearch")?.value || "").trim().toLowerCase();
  const category = el("taskMaterialCategorySelect")?.value || "";
  const filters = getTechnicalFilters30410();

  if(category) rows = rows.filter(m => m.categoria === category);

  Object.entries(filters).forEach(([k,v]) => {
    if(!v) return;
    rows = rows.filter(m => String(m[k] || "").toLowerCase().includes(v));
  });

  if(!q) return rows.slice(0, 60);

  const tokens = q.split(/\s+/).filter(Boolean);
  return rows.map(m => {
    const code = String(m.codigo || "").toLowerCase();
    const name = String(m.nome || "").toLowerCase();
    const cat = String(m.categoria || "").toLowerCase();
    let score = 0;
    if(code.includes(q)) score += 8;
    if(name.includes(q)) score += 6;
    if(cat.includes(q)) score += 4;
    if(name.startsWith(q)) score += 2;
    tokens.forEach(t => {
      if(code.includes(t)) score += 2;
      if(name.includes(t)) score += 2;
      if(cat.includes(t)) score += 1;
    });
    return {...m, _score:score};
  }).filter(m => m._score > 0).sort((a,b) => b._score - a._score || String(a.nome || "").localeCompare(String(b.nome || ""),"pt-BR")).slice(0, 60);
}
function metaText30410(m){
  const parts = [m.unidade, m.categoria];
  if(m.tipo) parts.push(m.tipo);
  if(m.rosca) parts.push(m.rosca);
  if(m.diametroInterno) parts.push(`DI ${m.diametroInterno}`);
  if(m.diametroExterno) parts.push(`DE ${m.diametroExterno}`);
  if(m.diametro && !m.diametroExterno) parts.push(`Ø ${m.diametro}`);
  if(m.largura) parts.push(`Larg ${m.largura}`);
  if(m.comprimento) parts.push(`Comp ${m.comprimento}`);
  if(m.perfil) parts.push(m.perfil);
  if(m.material) parts.push(m.material);
  return parts.filter(Boolean).join(" • ");
}
function renderTaskMaterialSearch30410(){
  const box = el("taskMaterialSearchResults");
  if(!box) return;
  const rows = searchLegacyMaterials30410();
  box.innerHTML = rows.map(m => `
    <div class="item" onclick="window.pickTaskMaterial30410('${safe(m.id)}')">
      <strong>${safe(m.codigo)}</strong>
      <div>${safe(m.nome)}</div>
      <div class="helper-text">${safe(metaText30410(m))}</div>
    </div>
  `).join("") || `<div class="helper-text">Nenhum material encontrado.</div>`;
}
window.pickTaskMaterial30410 = function(id){
  normalizeMaterialsForLegacyEngine();
  const m = legacyMaterialsRows().find(x => x.id === id);
  if(!m) return;
  if(el("taskMaterialPicked")) el("taskMaterialPicked").textContent = `${m.codigo} • ${m.nome}`;
  const sel = el("taskMaterialSelect");
  if(sel) sel.innerHTML = `<option value="${safe(m.id)}">${safe(m.codigo)} • ${safe(m.nome)}</option>`;
  if(el("taskMaterialQty")) el("taskMaterialQty").value = "1";
}
function renderTaskMaterialDraftList30410(){
  const box = el("taskMaterialDraftList");
  if(!box) return;
  box.innerHTML = (state.selectedMaterials || []).map((m,idx) => `
    <div class="chip">
      <div>${safe(m.codigo || "-")} • ${safe(m.descricao || m.nome || "-")}${m.categoria ? " • " + safe(m.categoria) : ""} • qtd ${safe(String(m.quantidade || 1))}</div>
      <div class="row">
        <button class="small danger" onclick="removeSelectedMaterial(${idx})">x</button>
      </div>
    </div>
  `).join("") || `<div class="helper-text">Nenhum material selecionado.</div>`;
}
function addTaskMaterial30410(){
  normalizeMaterialsForLegacyEngine();
  const id = String(el("taskMaterialSelect")?.value || "");
  const qty = Math.max(1, Number(el("taskMaterialQty")?.value || 1));
  if(!id) return;
  const m = legacyMaterialsRows().find(x => x.id === id);
  if(!m) return;
  const exists = (state.selectedMaterials || []).some(x => String(x.codigo || "") === String(m.codigo) && String(x.descricao || x.nome || "") === String(m.nome));
  if(exists) return;
  state.selectedMaterials.push({
    codigo:m.codigo,
    descricao:m.nome,
    nome:m.nome,
    categoria:m.categoria,
    quantidade:qty
  });
  renderSelectedMaterials();
  renderTaskMaterialDraftList30410();
}
function clearTaskMaterials30410(){
  state.selectedMaterials = [];
  renderSelectedMaterials();
  renderTaskMaterialDraftList30410();
  const sel = el("taskMaterialSelect");
  if(sel) sel.innerHTML = `<option value="">Nenhum material selecionado</option>`;
  if(el("taskMaterialPicked")) el("taskMaterialPicked").textContent = "⬇ Toque em um material para selecionar";
}
renderSelectedMaterials = function(){
  const html = (state.selectedMaterials || []).map((m,idx)=>`
    <div class="chip">
      <div>${safe(m.codigo || "-")} • ${safe(m.descricao || m.nome || "-")}${m.categoria ? " • " + safe(m.categoria) : ""} • qtd ${safe(String(m.quantidade || 1))}</div>
      <div class="row">
        <button class="small secondary" onclick="window.adjustMaterialQty(${idx},-1)">-</button>
        <button class="small secondary" onclick="window.adjustMaterialQty(${idx},1)">+</button>
        <button class="small danger" onclick="removeSelectedMaterial(${idx})">x</button>
      </div>
    </div>
  `).join("") || `<div class="helper-text">Nenhum material selecionado.</div>`;
  const legacyBox = el("selectedMaterials");
  const draftBox = el("taskMaterialDraftList");
  if(legacyBox) legacyBox.innerHTML = html;
  if(draftBox) draftBox.innerHTML = html;
};
const __origRemove30410 = removeSelectedMaterial;
removeSelectedMaterial = function(idx){
  __origRemove30410(idx);
  renderTaskMaterialDraftList30410();
};

async function ensureLegacyMaterials30410(){
  if(!Array.isArray(state.materiais) || state.materiais.length === 0){
    try{
      const snap = await db.collection("materiais").get();
      state.materiais = snap.docs.map(d=>({id:d.id,...d.data()})).filter(matchesScope);
    }catch(e){
      console.error(e);
    }
  }
  normalizeMaterialsForLegacyEngine();
  renderTaskMaterialCategorySelect30410();
  renderTaskMaterialTechFilters30410();
  renderTaskMaterialSearch30410();
  renderTaskMaterialDraftList30410();
}
const __origLoad30410 = loadCollections;
loadCollections = async function(){
  await __origLoad30410();
  await ensureLegacyMaterials30410();
};
const __origSetView30410 = setView;
setView = function(view){
  __origSetView30410(view);
  if(view === "pendencias"){
    setTimeout(()=>{ ensureLegacyMaterials30410(); }, 0);
    setTimeout(()=>{ ensureLegacyMaterials30410(); }, 300);
  }
};
setTimeout(() => {
  const searchInput = el("taskMaterialSearch");
  const catSel = el("taskMaterialCategorySelect");
  const btnToggle = el("btnToggleTaskFilters");
  const btnApply = el("btnApplyTaskMaterialFilters");
  const btnClear = el("btnClearTaskMaterialFilters");
  const btnAdd = el("btnAddTaskMaterial");
  const btnClearM = el("btnClearTaskMaterials");

  searchInput?.addEventListener("input", renderTaskMaterialSearch30410);
  catSel?.addEventListener("change", () => {
    renderTaskMaterialTechFilters30410();
    renderTaskMaterialSearch30410();
  });
  btnToggle?.addEventListener("click", ()=> {
    el("taskMaterialTechFiltersWrap")?.classList.toggle("hidden");
  });
  btnApply?.addEventListener("click", renderTaskMaterialSearch30410);
  btnClear?.addEventListener("click", ()=> {
    const wrap = el("taskMaterialTechFilters");
    wrap?.querySelectorAll("input,select").forEach(n => n.value = "");
    renderTaskMaterialSearch30410();
  });
  btnAdd?.addEventListener("click", addTaskMaterial30410);
  btnClearM?.addEventListener("click", clearTaskMaterials30410);
  ensureLegacyMaterials30410();
}, 0);


// ===== 30.4.10.1 FORÇA BUSCA INTELIGENTE E CATEGORIAS =====
function _mCode101(m){ return String(m?.codigo || m?.code || m?.cod || m?.materialCodigo || m?.sku || m?.id || "-").trim(); }
function _mName101(m){ return String(m?.nome || m?.descricao || m?.description || m?.desc || m?.materialNome || "Sem descrição").trim(); }
function _mUnit101(m){ return String(m?.unidade || m?.unit || m?.um || "UN").trim(); }
function _mInferCat101(text){
  const t = String(text || "").toLowerCase();
  if(t.includes("rol")) return "Rolamentos";
  if(t.includes("paraf")) return "Parafusos";
  if(t.includes("porca")) return "Porcas";
  if(t.includes("o-ring") || t.includes("oring")) return "O-rings";
  if(t.includes("retentor")) return "Retentores";
  if(t.includes("correia")) return "Correias";
  if(t.includes("polia")) return "Polias";
  if(t.includes("válvula") || t.includes("valvula")) return "Válvulas";
  if(t.includes("sensor")) return "Sensores";
  if(t.includes("relé") || t.includes("rele")) return "Relés";
  if(t.includes("resist")) return "Resistências";
  return "Outros";
}
function _mCat101(m){ return String(m?.categoria || m?.category || m?.grupo || _mInferCat101(`${_mCode101(m)} ${_mName101(m)}`)).trim(); }
function _mVal101(m, keys){
  for(const k of keys){
    if(m && m[k] !== undefined && m[k] !== null && String(m[k]).trim() !== "") return String(m[k]).trim();
  }
  return "";
}
function _mNorm101(m){
  return {
    ...m,
    codigo:_mCode101(m),
    nome:_mName101(m),
    unidade:_mUnit101(m),
    categoria:_mCat101(m),
    tipo:_mVal101(m, ["tipo","subtipo","cabeca","headType"]),
    rosca:_mVal101(m, ["rosca","thread","bitola"]),
    diametro:_mVal101(m, ["diametro","diameter"]),
    comprimento:_mVal101(m, ["comprimento","length","comp"]),
    diametroInterno:_mVal101(m, ["diametroInterno","diInterno"]),
    diametroExterno:_mVal101(m, ["diametroExterno","deExterno"]),
    largura:_mVal101(m, ["largura"]),
    perfil:_mVal101(m, ["perfil"]),
    material:_mVal101(m, ["material"])
  };
}
function _mCfg101(category){
  if(category === "Parafusos"){
    return [
      {key:"tipo", label:"Tipo", type:"select"},
      {key:"rosca", label:"Rosca", type:"text", placeholder:"M8, NC 3/8, W 1/2"},
      {key:"diametro", label:"Diâmetro", type:"text"},
      {key:"comprimento", label:"Comprimento", type:"text"}
    ];
  }
  if(category === "Rolamentos"){
    return [
      {key:"diametroInterno", label:"Diâmetro interno", type:"text"},
      {key:"diametroExterno", label:"Diâmetro externo", type:"text"},
      {key:"largura", label:"Largura", type:"text"}
    ];
  }
  if(category === "O-rings" || category === "Retentores"){
    return [
      {key:"diametroInterno", label:"Diâmetro interno", type:"text"},
      {key:"diametroExterno", label:"Diâmetro externo", type:"text"},
      {key:"perfil", label:"Perfil", type:"text"},
      {key:"material", label:"Material", type:"text"}
    ];
  }
  if(category === "Correias"){
    return [
      {key:"tipo", label:"Tipo", type:"text"},
      {key:"comprimento", label:"Comprimento", type:"text"},
      {key:"perfil", label:"Perfil", type:"text"}
    ];
  }
  return [];
}
async function forceLoadMaterials101(){
  const search = el("taskMaterialSearch");
  const catSel = el("taskMaterialCategorySelect");
  const results = el("taskMaterialSearchResults");
  if(!search || !catSel || !results) return;

  try{
    const snap = await db.collection("materiais").get();
    state._m101 = snap.docs.map(d=>({id:d.id,...d.data()})).filter(matchesScope).map(_mNorm101);
  }catch(e){
    console.error(e);
    state._m101 = [];
  }

  const counts = {};
  (state._m101 || []).forEach(m => counts[m.categoria] = (counts[m.categoria] || 0) + 1);
  const cats = Object.keys(counts).sort((a,b)=>a.localeCompare(b,"pt-BR"));
  const currentCat = catSel.value;
  catSel.innerHTML = `<option value="">Todos (${(state._m101 || []).length})</option>` + cats.map(c=>`<option value="${safe(c)}">${safe(c)} (${counts[c]})</option>`).join("");
  if(currentCat && counts[currentCat]) catSel.value = currentCat;

  function renderTechFilters(){
    const wrap = el("taskMaterialTechFilters");
    if(!wrap) return;
    const category = catSel.value || "";
    const conf = _mCfg101(category);
    if(!conf.length){
      wrap.innerHTML = `<div class="helper-text">Nenhum filtro técnico específico para esta categoria.</div>`;
      return;
    }
    wrap.innerHTML = conf.map(f => {
      if(f.type === "select"){
        const opts = [...new Set((state._m101 || []).filter(m => !category || m.categoria === category).map(m => String(m[f.key] || "").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
        return `<label>${safe(f.label)}</label><select id="m101_${safe(f.key)}"><option value="">Todos</option>${opts.map(v=>`<option value="${safe(v)}">${safe(v)}</option>`).join("")}</select>`;
      }
      return `<label>${safe(f.label)}</label><input id="m101_${safe(f.key)}" type="text" placeholder="${safe(f.placeholder || "")}" />`;
    }).join("");
  }
  function getFilters(){
    const category = catSel.value || "";
    const conf = _mCfg101(category);
    const out = {};
    conf.forEach(f => out[f.key] = String(el(`m101_${f.key}`)?.value || "").trim().toLowerCase());
    return out;
  }
  function metaText(m){
    const parts = [m.unidade, m.categoria];
    if(m.tipo) parts.push(m.tipo);
    if(m.rosca) parts.push(m.rosca);
    if(m.diametroInterno) parts.push(`DI ${m.diametroInterno}`);
    if(m.diametroExterno) parts.push(`DE ${m.diametroExterno}`);
    if(m.diametro && !m.diametroExterno) parts.push(`Ø ${m.diametro}`);
    if(m.largura) parts.push(`Larg ${m.largura}`);
    if(m.comprimento) parts.push(`Comp ${m.comprimento}`);
    if(m.perfil) parts.push(m.perfil);
    if(m.material) parts.push(m.material);
    return parts.filter(Boolean).join(" • ");
  }
  function queryRows(){
    let rows = (state._m101 || []).slice();
    const q = String(search.value || "").trim().toLowerCase();
    const category = catSel.value || "";
    const filters = getFilters();
    if(category) rows = rows.filter(m => m.categoria === category);
    Object.entries(filters).forEach(([k,v]) => {
      if(!v) return;
      rows = rows.filter(m => String(m[k] || "").toLowerCase().includes(v));
    });
    if(!q) return rows.slice(0, 60);
    const tokens = q.split(/\s+/).filter(Boolean);
    return rows.map(m => {
      const code = String(m.codigo || "").toLowerCase();
      const name = String(m.nome || "").toLowerCase();
      const cat = String(m.categoria || "").toLowerCase();
      let score = 0;
      if(code.includes(q)) score += 8;
      if(name.includes(q)) score += 6;
      if(cat.includes(q)) score += 4;
      if(name.startsWith(q)) score += 2;
      tokens.forEach(t => {
        if(code.includes(t)) score += 2;
        if(name.includes(t)) score += 2;
        if(cat.includes(t)) score += 1;
      });
      return {...m, _score:score};
    }).filter(m => m._score > 0).sort((a,b)=>b._score-a._score || String(a.nome || "").localeCompare(String(b.nome || ""),"pt-BR")).slice(0,60);
  }
  function renderResults(){
    const rows = queryRows();
    results.innerHTML = rows.map(m => `
      <div class="item" onclick="window.pickTaskMaterial304101('${safe(m.id)}')">
        <strong>${safe(m.codigo)}</strong>
        <div>${safe(m.nome)}</div>
        <div class="helper-text">${safe(metaText(m))}</div>
      </div>
    `).join("") || `<div class="helper-text">Nenhum material encontrado.</div>`;
  }

  window.pickTaskMaterial304101 = function(id){
    const m = (state._m101 || []).find(x => x.id === id);
    if(!m) return;
    const sel = el("taskMaterialSelect");
    const picked = el("taskMaterialPicked");
    if(sel) sel.innerHTML = `<option value="${safe(m.id)}">${safe(m.codigo)} • ${safe(m.nome)}</option>`;
    if(picked) picked.textContent = `${m.codigo} • ${m.nome}`;
    const qty = el("taskMaterialQty");
    if(qty) qty.value = "1";
  };

  function addSelected(){
    const id = String(el("taskMaterialSelect")?.value || "");
    const qty = Math.max(1, Number(el("taskMaterialQty")?.value || 1));
    if(!id) return;
    const m = (state._m101 || []).find(x => x.id === id);
    if(!m) return;
    if((state.selectedMaterials || []).some(x => String(x.codigo || "") === String(m.codigo))) return;
    state.selectedMaterials.push({
      codigo:m.codigo,
      descricao:m.nome,
      nome:m.nome,
      categoria:m.categoria,
      quantidade:qty
    });
    renderSelectedMaterials();
  }
  function clearSelected(){
    state.selectedMaterials = [];
    renderSelectedMaterials();
    const sel = el("taskMaterialSelect");
    if(sel) sel.innerHTML = `<option value="">Nenhum material selecionado</option>`;
    const picked = el("taskMaterialPicked");
    if(picked) picked.textContent = "⬇ Toque em um material para selecionar";
  }

  renderTechFilters();
  renderResults();

  if(!search.dataset.m101bound){
    search.dataset.m101bound = "1";
    search.addEventListener("input", renderResults);
  }
  if(!catSel.dataset.m101bound){
    catSel.dataset.m101bound = "1";
    catSel.addEventListener("change", () => {
      renderTechFilters();
      renderResults();
    });
  }
  const btnToggle = el("btnToggleTaskFilters");
  if(btnToggle && !btnToggle.dataset.m101bound){
    btnToggle.dataset.m101bound = "1";
    btnToggle.addEventListener("click", ()=> {
      el("taskMaterialTechFiltersWrap")?.classList.toggle("hidden");
    });
  }
  const btnApply = el("btnApplyTaskMaterialFilters");
  if(btnApply && !btnApply.dataset.m101bound){
    btnApply.dataset.m101bound = "1";
    btnApply.addEventListener("click", renderResults);
  }
  const btnClear = el("btnClearTaskMaterialFilters");
  if(btnClear && !btnClear.dataset.m101bound){
    btnClear.dataset.m101bound = "1";
    btnClear.addEventListener("click", ()=> {
      const wrap = el("taskMaterialTechFilters");
      wrap?.querySelectorAll("input,select").forEach(n => n.value = "");
      renderResults();
    });
  }
  const btnAdd = el("btnAddTaskMaterial");
  if(btnAdd && !btnAdd.dataset.m101bound){
    btnAdd.dataset.m101bound = "1";
    btnAdd.addEventListener("click", addSelected);
  }
  const btnClearM = el("btnClearTaskMaterials");
  if(btnClearM && !btnClearM.dataset.m101bound){
    btnClearM.dataset.m101bound = "1";
    btnClearM.addEventListener("click", clearSelected);
  }
}

const __origLoadCollections101 = loadCollections;
loadCollections = async function(){
  await __origLoadCollections101();
  await forceLoadMaterials101();
};

document.addEventListener("DOMContentLoaded", function(){
  setTimeout(()=>{ forceLoadMaterials101(); }, 500);
  setTimeout(()=>{ forceLoadMaterials101(); }, 1500);
  setTimeout(()=>{ forceLoadMaterials101(); }, 3000);
});


// ===== 30.4.10.2 REMOVE SCOPE FILTER FROM MATERIAIS =====
async function forceLoadMaterials101(){
  const search = el("taskMaterialSearch");
  const catSel = el("taskMaterialCategorySelect");
  const results = el("taskMaterialSearchResults");
  const debug = el("taskMaterialDebug");
  if(!search || !catSel || !results) return;

  try{
    const snap = await db.collection("materiais").get();
    // intentionally NO matchesScope here
    state._m101 = snap.docs.map(d=>({id:d.id,...d.data()})).map(_mNorm101);
  }catch(e){
    console.error(e);
    state._m101 = [];
    if(debug) debug.textContent = "Erro ao carregar materiais: " + (e.message || e);
  }

  const counts = {};
  (state._m101 || []).forEach(m => counts[m.categoria] = (counts[m.categoria] || 0) + 1);
  const cats = Object.keys(counts).sort((a,b)=>a.localeCompare(b,"pt-BR"));
  const currentCat = catSel.value;
  catSel.innerHTML = `<option value="">Todos (${(state._m101 || []).length})</option>` + cats.map(c=>`<option value="${safe(c)}">${safe(c)} (${counts[c]})</option>`).join("");
  if(currentCat && counts[currentCat]) catSel.value = currentCat;
  if(debug){
    debug.textContent = `Materiais carregados: ${(state._m101 || []).length} • categorias: ${cats.length}`;
  }

  function renderTechFilters(){
    const wrap = el("taskMaterialTechFilters");
    if(!wrap) return;
    const category = catSel.value || "";
    const conf = _mCfg101(category);
    if(!conf.length){
      wrap.innerHTML = `<div class="helper-text">Nenhum filtro técnico específico para esta categoria.</div>`;
      return;
    }
    wrap.innerHTML = conf.map(f => {
      if(f.type === "select"){
        const opts = [...new Set((state._m101 || []).filter(m => !category || m.categoria === category).map(m => String(m[f.key] || "").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
        return `<label>${safe(f.label)}</label><select id="m101_${safe(f.key)}"><option value="">Todos</option>${opts.map(v=>`<option value="${safe(v)}">${safe(v)}</option>`).join("")}</select>`;
      }
      return `<label>${safe(f.label)}</label><input id="m101_${safe(f.key)}" type="text" placeholder="${safe(f.placeholder || "")}" />`;
    }).join("");
  }
  function getFilters(){
    const category = catSel.value || "";
    const conf = _mCfg101(category);
    const out = {};
    conf.forEach(f => out[f.key] = String(el(`m101_${f.key}`)?.value || "").trim().toLowerCase());
    return out;
  }
  function metaText(m){
    const parts = [m.unidade, m.categoria];
    if(m.tipo) parts.push(m.tipo);
    if(m.rosca) parts.push(m.rosca);
    if(m.diametroInterno) parts.push(`DI ${m.diametroInterno}`);
    if(m.diametroExterno) parts.push(`DE ${m.diametroExterno}`);
    if(m.diametro && !m.diametroExterno) parts.push(`Ø ${m.diametro}`);
    if(m.largura) parts.push(`Larg ${m.largura}`);
    if(m.comprimento) parts.push(`Comp ${m.comprimento}`);
    if(m.perfil) parts.push(m.perfil);
    if(m.material) parts.push(m.material);
    return parts.filter(Boolean).join(" • ");
  }
  function queryRows(){
    let rows = (state._m101 || []).slice();
    const q = String(search.value || "").trim().toLowerCase();
    const category = catSel.value || "";
    const filters = getFilters();
    if(category) rows = rows.filter(m => m.categoria === category);
    Object.entries(filters).forEach(([k,v]) => {
      if(!v) return;
      rows = rows.filter(m => String(m[k] || "").toLowerCase().includes(v));
    });
    if(!q) return rows.slice(0, 60);
    const tokens = q.split(/\s+/).filter(Boolean);
    return rows.map(m => {
      const code = String(m.codigo || "").toLowerCase();
      const name = String(m.nome || "").toLowerCase();
      const cat = String(m.categoria || "").toLowerCase();
      let score = 0;
      if(code.includes(q)) score += 8;
      if(name.includes(q)) score += 6;
      if(cat.includes(q)) score += 4;
      if(name.startsWith(q)) score += 2;
      tokens.forEach(t => {
        if(code.includes(t)) score += 2;
        if(name.includes(t)) score += 2;
        if(cat.includes(t)) score += 1;
      });
      return {...m, _score:score};
    }).filter(m => m._score > 0).sort((a,b)=>b._score-a._score || String(a.nome || "").localeCompare(String(b.nome || ""),"pt-BR")).slice(0,60);
  }
  function renderResults(){
    const rows = queryRows();
    results.innerHTML = rows.map(m => `
      <div class="item" onclick="window.pickTaskMaterial304101('${safe(m.id)}')">
        <strong>${safe(m.codigo)}</strong>
        <div>${safe(m.nome)}</div>
        <div class="helper-text">${safe(metaText(m))}</div>
      </div>
    `).join("") || `<div class="helper-text">Nenhum material encontrado.</div>`;
  }

  window.pickTaskMaterial304101 = function(id){
    const m = (state._m101 || []).find(x => x.id === id);
    if(!m) return;
    const sel = el("taskMaterialSelect");
    const picked = el("taskMaterialPicked");
    if(sel) sel.innerHTML = `<option value="${safe(m.id)}">${safe(m.codigo)} • ${safe(m.nome)}</option>`;
    if(picked) picked.textContent = `${m.codigo} • ${m.nome}`;
    const qty = el("taskMaterialQty");
    if(qty) qty.value = "1";
  };

  function addSelected(){
    const id = String(el("taskMaterialSelect")?.value || "");
    const qty = Math.max(1, Number(el("taskMaterialQty")?.value || 1));
    if(!id) return;
    const m = (state._m101 || []).find(x => x.id === id);
    if(!m) return;
    if((state.selectedMaterials || []).some(x => String(x.codigo || "") === String(m.codigo))) return;
    state.selectedMaterials.push({
      codigo:m.codigo,
      descricao:m.nome,
      nome:m.nome,
      categoria:m.categoria,
      quantidade:qty
    });
    renderSelectedMaterials();
  }
  function clearSelected(){
    state.selectedMaterials = [];
    renderSelectedMaterials();
    const sel = el("taskMaterialSelect");
    if(sel) sel.innerHTML = `<option value="">Nenhum material selecionado</option>`;
    const picked = el("taskMaterialPicked");
    if(picked) picked.textContent = "⬇ Toque em um material para selecionar";
  }

  renderTechFilters();
  renderResults();

  if(!search.dataset.m101bound){
    search.dataset.m101bound = "1";
    search.addEventListener("input", renderResults);
  }
  if(!catSel.dataset.m101bound){
    catSel.dataset.m101bound = "1";
    catSel.addEventListener("change", () => {
      renderTechFilters();
      renderResults();
    });
  }
  const btnToggle = el("btnToggleTaskFilters");
  if(btnToggle && !btnToggle.dataset.m101bound){
    btnToggle.dataset.m101bound = "1";
    btnToggle.addEventListener("click", ()=> {
      el("taskMaterialTechFiltersWrap")?.classList.toggle("hidden");
    });
  }
  const btnApply = el("btnApplyTaskMaterialFilters");
  if(btnApply && !btnApply.dataset.m101bound){
    btnApply.dataset.m101bound = "1";
    btnApply.addEventListener("click", renderResults);
  }
  const btnClear = el("btnClearTaskMaterialFilters");
  if(btnClear && !btnClear.dataset.m101bound){
    btnClear.dataset.m101bound = "1";
    btnClear.addEventListener("click", ()=> {
      const wrap = el("taskMaterialTechFilters");
      wrap?.querySelectorAll("input,select").forEach(n => n.value = "");
      renderResults();
    });
  }
  const btnAdd = el("btnAddTaskMaterial");
  if(btnAdd && !btnAdd.dataset.m101bound){
    btnAdd.dataset.m101bound = "1";
    btnAdd.addEventListener("click", addSelected);
  }
  const btnClearM = el("btnClearTaskMaterials");
  if(btnClearM && !btnClearM.dataset.m101bound){
    btnClearM.dataset.m101bound = "1";
    btnClearM.addEventListener("click", clearSelected);
  }
}




const __origSetView3050 = setView;
setView = function(view){
  __origSetView3050(view);
  const meta = carouselViewMeta[view];
  const title = el("functionSpotlightTitle");
  const desc = el("functionSpotlightDesc");
  if(meta && title && desc){
    title.textContent = meta.title;
    desc.textContent = meta.desc;
  }
  const activeCard = document.querySelector(`.carousel-card[data-view="${view}"]`);
  activeCard?.scrollIntoView({behavior:"smooth", inline:"center", block:"nearest"});
};


// ===== 30.5.1 CARROSSEL CENTRAL =====
function setupCarouselCenter(){
  const nav = el("carouselNav");
  if(!nav || nav.dataset.ready === "1") return;
  nav.dataset.ready = "1";

  const cards = Array.from(nav.querySelectorAll(".carousel-card"));
  const dotsWrap = el("carouselDots");
  const prev = el("carouselPrev");
  const next = el("carouselNext");

  if(dotsWrap){
    dotsWrap.innerHTML = cards.map((_,i)=>`<button type="button" class="carousel-dot${i===0?" active":""}" data-index="${i}" aria-label="Ir para item ${i+1}"></button>`).join("");
  }

  function nearestIndex(){
    const navRect = nav.getBoundingClientRect();
    const center = navRect.left + navRect.width / 2;
    let bestIdx = 0;
    let bestDist = Infinity;
    cards.forEach((card, idx) => {
      const r = card.getBoundingClientRect();
      const cardCenter = r.left + r.width / 2;
      const dist = Math.abs(center - cardCenter);
      if(dist < bestDist){
        bestDist = dist;
        bestIdx = idx;
      }
    });
    return bestIdx;
  }

  function activateByIndex(idx, smooth=true){
    const card = cards[idx];
    if(!card) return;
    cards.forEach(c => c.classList.remove("active"));
    card.classList.add("active");
    if(smooth){
      card.scrollIntoView({behavior:"smooth", inline:"center", block:"nearest"});
    }
    const view = card.dataset.view;
    if(view){
      document.querySelectorAll(".nav-btn").forEach(btn => btn.classList.toggle("active", btn === card));
      if(typeof setView === "function") setView(view);
    }
    if(dotsWrap){
      dotsWrap.querySelectorAll(".carousel-dot").forEach((d,i)=>d.classList.toggle("active", i===idx));
    }
  }

  let ticking = false;
  nav.addEventListener("scroll", () => {
    if(ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false
    });
  });

  nav.addEventListener("scroll", () => {
    clearTimeout(nav._snapTimer);
    nav._snapTimer = setTimeout(() => {
      const idx = nearestIndex();
      cards.forEach(c => c.classList.remove("active"));
      if(cards[idx]) cards[idx].classList.add("active");
      if(dotsWrap){
        dotsWrap.querySelectorAll(".carousel-dot").forEach((d,i)=>d.classList.toggle("active", i===idx));
      }
    }, 90);
  });

  cards.forEach((card, idx) => {
    card.addEventListener("click", () => activateByIndex(idx, true));
  });

  dotsWrap?.querySelectorAll(".carousel-dot").forEach(dot => {
    dot.addEventListener("click", () => {
      activateByIndex(Number(dot.dataset.index || 0), true);
    });
  });

  prev?.addEventListener("click", () => {
    const idx = Math.max(0, nearestIndex() - 1);
    activateByIndex(idx, true);
  });

  next?.addEventListener("click", () => {
    const idx = Math.min(cards.length - 1, nearestIndex() + 1);
    activateByIndex(idx, true);
  });

  setTimeout(() => activateByIndex(0, false), 100);
}

document.addEventListener("DOMContentLoaded", () => {
  setTimeout(setupCarouselCenter, 150);
});








// ===== 30.7.0 TEMA PROFISSIONAL =====
function initProfessionalThemeToggle(){
  const toggle = document.getElementById("themeToggle");
  if(!toggle || toggle.dataset.ready === "1") return;
  toggle.dataset.ready = "1";

  const saved = localStorage.getItem("theme");
  if(saved === "dark"){
    document.body.classList.add("dark");
  }else{
    document.body.classList.remove("dark");
  }

  toggle.addEventListener("click", () => {
    const isDark = document.body.classList.toggle("dark");
    localStorage.setItem("theme", isDark ? "dark" : "light");
  });
}

document.addEventListener("DOMContentLoaded", initProfessionalThemeToggle);
window.addEventListener("load", initProfessionalThemeToggle);
setTimeout(initProfessionalThemeToggle, 300);

function applyIndicatorStates(){
 const cards=document.querySelectorAll(".grid-4 .card");
 cards.forEach(card=>{
  card.classList.add("indicator");
  const numEl=card.querySelector(".big");
  if(!numEl)return;
  const value=parseInt(numEl.textContent.trim())||0;
  card.classList.remove("low","medium","high");
  let labelText="";
  if(value===0){card.classList.add("low");labelText="ESTÁVEL";}
  else if(value<=3){card.classList.add("medium");labelText="ATENÇÃO";}
  else{card.classList.add("high");labelText="CRÍTICO";}
  if(!card.querySelector(".status-label")){
    const label=document.createElement("div");
    label.className="status-label";
    label.textContent=labelText;
    card.appendChild(label);
  }
 });
}
document.addEventListener("DOMContentLoaded",applyIndicatorStates);
setTimeout(applyIndicatorStates,800);


// ===== 31.0.0 CARROSSEL COM DADOS REAIS =====
function pct(v, total){
  if(!total) return 0;
  return Math.max(0, Math.min(100, Math.round((Number(v)||0) / (Number(total)||1) * 100)));
}
function statusText(count){
  const n = Number(count)||0;
  if(n === 0) return "estável";
  if(n <= 3) return "atenção";
  return "crítico";
}
function bar(heightPct){
  const h = Math.max(10, Math.min(100, Math.round(heightPct)));
  return `<div class="carousel-bar" style="height:${h}%"></div>`;
}
function kpiCell(value, label){
  return `<div class="carousel-kpi"><div class="carousel-kpi-value">${safe(String(value))}</div><div class="carousel-kpi-label">${safe(label)}</div></div>`;
}
function chips(items){
  return items.map(i=>`<div class="carousel-chip ${safe(i.cls||"")}">${safe(i.label)}</div>`).join("");
}
function cardHtml(module, data){
  if(module === "dashboard"){
    return `
      <div class="carousel-live">
        <div class="carousel-live-head">
          <div class="carousel-live-tag">painel operacional</div>
          <div class="carousel-live-status">${safe(statusText(data.totalPend))}</div>
        </div>
        <div class="carousel-live-main">
          <div>
            <div class="carousel-live-number">${safe(String(data.totalPend))}</div>
            <div class="carousel-live-caption">pendências no escopo</div>
          </div>
          <div class="carousel-ring" style="--pct:${pct(data.tasksHoje, Math.max(1,data.totalPend||1))}" data-label="${safe(String(data.tasksHoje))}"></div>
        </div>
        <div class="carousel-live-grid">
          ${kpiCell(data.seguranca, "segurança")}
          ${kpiCell(data.naoConcluidas, "não concluídas")}
          ${kpiCell(data.tasksHoje, "tasks hoje")}
          ${kpiCell(data.materiais, "materiais")}
        </div>
        <div class="carousel-legend">
          ${chips([
            {cls:"dot-blue", label:`setores ${data.setores}`},
            {cls:"dot-green", label:`máquinas ${data.maquinas}`},
            {cls:"dot-yellow", label:`áreas ${data.areas}`}
          ])}
        </div>
      </div>`;
  }
  if(module === "pendencias"){
    return `
      <div class="carousel-live">
        <div class="carousel-live-head">
          <div class="carousel-live-tag">controle de pendências</div>
          <div class="carousel-live-status">${safe(statusText(data.abertas + data.pausadas))}</div>
        </div>
        <div class="carousel-live-main">
          <div>
            <div class="carousel-live-number">${safe(String(data.total))}</div>
            <div class="carousel-live-caption">total monitorado</div>
          </div>
          <div class="carousel-ring" style="--pct:${pct(data.concluidas, Math.max(1,data.total))}" data-label="${safe(String(data.concluidas))}"></div>
        </div>
        <div class="carousel-live-grid">
          ${kpiCell(data.abertas, "abertas")}
          ${kpiCell(data.concluidas, "concluídas")}
          ${kpiCell(data.pausadas, "paradas")}
          ${kpiCell(data.aguardandoMaterial, "aguard. material")}
        </div>
        <div class="carousel-bars">
          ${bar(pct(data.abertas, Math.max(1,data.total)))}
          ${bar(pct(data.concluidas, Math.max(1,data.total)))}
          ${bar(pct(data.pausadas, Math.max(1,data.total)))}
          ${bar(pct(data.aguardandoMaterial, Math.max(1,data.total)))}
          ${bar(pct(data.naoConcluidas, Math.max(1,data.total)))}
        </div>
      </div>`;
  }
  if(module === "programacao"){
    return `
      <div class="carousel-live">
        <div class="carousel-live-head">
          <div class="carousel-live-tag">planejamento diário</div>
          <div class="carousel-live-status">${safe(data.capacidadeStatus)}</div>
        </div>
        <div class="carousel-live-main">
          <div>
            <div class="carousel-live-number">${safe(String(data.tasksHoje))}</div>
            <div class="carousel-live-caption">tarefas do dia</div>
          </div>
          <div class="carousel-ring" style="--pct:${Math.max(0, Math.min(100, Math.round(data.capacidadePct)))}" data-label="${safe(String(Math.round(data.capacidadePct)))}%"></div>
        </div>
        <div class="carousel-live-grid">
          ${kpiCell(data.horasHoje.toFixed(1), "horas alocadas")}
          ${kpiCell(data.manutentores, "manutentores")}
          ${kpiCell(data.sobrecarregados, "sobrecarregados")}
          ${kpiCell(data.livres, "com folga")}
        </div>
        <div class="carousel-bars">
          ${bar(Math.min(100, data.capacidadePct))}
          ${bar(pct(data.sobrecarregados, Math.max(1,data.manutentores)))}
          ${bar(pct(data.livres, Math.max(1,data.manutentores)))}
          ${bar(pct(data.tasksHoje, Math.max(1,data.tasksHoje + 2)))}
        </div>
      </div>`;
  }
  if(module === "estrutura"){
    return `
      <div class="carousel-live">
        <div class="carousel-live-head">
          <div class="carousel-live-tag">estrutura operacional</div>
          <div class="carousel-live-status">${safe(statusText(data.maquinasSemArea))}</div>
        </div>
        <div class="carousel-live-main">
          <div>
            <div class="carousel-live-number">${safe(String(data.maquinas))}</div>
            <div class="carousel-live-caption">máquinas cadastradas</div>
          </div>
          <div class="carousel-ring" style="--pct:${Math.max(0, Math.min(100, Math.round(data.cobertura)))}" data-label="${safe(String(Math.round(data.cobertura)))}%"></div>
        </div>
        <div class="carousel-live-grid">
          ${kpiCell(data.setores, "setores")}
          ${kpiCell(data.areas, "áreas")}
          ${kpiCell(data.maquinasSemArea, "sem área")}
          ${kpiCell(data.areasSemSetor, "áreas sem setor")}
        </div>
        <div class="carousel-legend">
          ${chips([
            {cls:"dot-blue", label:`cobertura ${Math.round(data.cobertura)}%`},
            {cls:"dot-yellow", label:`pendências estrut. ${data.maquinasSemArea + data.areasSemSetor}`}
          ])}
        </div>
      </div>`;
  }
  if(module === "usuarios"){
    return `
      <div class="carousel-live">
        <div class="carousel-live-head">
          <div class="carousel-live-tag">equipe e acessos</div>
          <div class="carousel-live-status">${safe(statusText(data.semSetor + data.semArea))}</div>
        </div>
        <div class="carousel-live-main">
          <div>
            <div class="carousel-live-number">${safe(String(data.total))}</div>
            <div class="carousel-live-caption">usuários ativos</div>
          </div>
          <div class="carousel-ring" style="--pct:${pct(data.gestores, Math.max(1,data.total))}" data-label="${safe(String(data.gestores))}"></div>
        </div>
        <div class="carousel-live-grid">
          ${kpiCell(data.gestores, "gestores")}
          ${kpiCell(data.manutentores, "manutentores")}
          ${kpiCell(data.semSetor, "sem setor")}
          ${kpiCell(data.semArea, "sem área padrinho")}
        </div>
        <div class="carousel-bars">
          ${bar(pct(data.gestores, Math.max(1,data.total)))}
          ${bar(pct(data.manutentores, Math.max(1,data.total)))}
          ${bar(pct(data.semSetor, Math.max(1,data.total)))}
          ${bar(pct(data.semArea, Math.max(1,data.total)))}
        </div>
      </div>`;
  }
  if(module === "materiais"){
    return `
      <div class="carousel-live">
        <div class="carousel-live-head">
          <div class="carousel-live-tag">base técnica de materiais</div>
          <div class="carousel-live-status">${safe(statusText(data.aguardandoMaterial))}</div>
        </div>
        <div class="carousel-live-main">
          <div>
            <div class="carousel-live-number">${safe(String(data.total))}</div>
            <div class="carousel-live-caption">materiais cadastrados</div>
          </div>
          <div class="carousel-ring" style="--pct:${pct(data.comUso, Math.max(1,data.total))}" data-label="${safe(String(data.comUso))}"></div>
        </div>
        <div class="carousel-live-grid">
          ${kpiCell(data.comUso, "em pendências")}
          ${kpiCell(data.aguardandoMaterial, "pend. material")}
          ${kpiCell(data.unicosUsados, "itens usados")}
          ${kpiCell(data.pendenciasComMat, "pend. com material")}
        </div>
        <div class="carousel-legend">
          ${chips([
            {cls:"dot-blue", label:`cadastro ${data.total}`},
            {cls:"dot-yellow", label:`aguardando ${data.aguardandoMaterial}`},
            {cls:"dot-green", label:`uso técnico ${data.unicosUsados}`}
          ])}
        </div>
      </div>`;
  }
  if(module === "teste"){
    return `
      <div class="carousel-live">
        <div class="carousel-live-head">
          <div class="carousel-live-tag">ambiente de teste</div>
          <div class="carousel-live-status">${safe(data.status)}</div>
        </div>
        <div class="carousel-live-main">
          <div>
            <div class="carousel-live-number">${safe(String(data.total))}</div>
            <div class="carousel-live-caption">registros de teste</div>
          </div>
          <div class="carousel-ring" style="--pct:${pct(data.pendenciasTeste, Math.max(1,data.total))}" data-label="${safe(String(data.pendenciasTeste))}"></div>
        </div>
        <div class="carousel-live-grid">
          ${kpiCell(data.pendenciasTeste, "pendências")}
          ${kpiCell(data.tasksTeste, "tasks")}
          ${kpiCell(data.usersTeste, "usuários")}
          ${kpiCell(data.materiaisTeste, "materiais")}
        </div>
        <div class="carousel-bars">
          ${bar(pct(data.pendenciasTeste, Math.max(1,data.total)))}
          ${bar(pct(data.tasksTeste, Math.max(1,data.total)))}
          ${bar(pct(data.usersTeste, Math.max(1,data.total)))}
          ${bar(pct(data.materiaisTeste, Math.max(1,data.total)))}
        </div>
      </div>`;
  }
  return "";
}
function buildCarouselLiveMetrics(){
  const pend = state.pendencias.filter(matchesScope);
  const tasksHoje = state.tasks.filter(t=>t.data===todayYmd() && matchesScope(t));
  const allUsers = state.users.filter(u=>matchesScope(u));
  const manutentoresHoje = allUsers.filter(u=>u.role==="manutentor");
  const horasHoje = tasksHoje.reduce((s,t)=>s+toNum(t.totalHoras),0);
  const capacidadeTotal = Math.max(1, manutentoresHoje.length * 7);
  const porPessoa = manutentoresHoje.map(u=>{
    const horas = tasksHoje.filter(t=>t.manutentorId===u.id).reduce((s,t)=>s+toNum(t.totalHoras),0);
    return {id:u.id, horas};
  });
  const sobrecarregados = porPessoa.filter(p=>p.horas > 7).length;
  const livres = porPessoa.filter(p=>p.horas < 4).length;
  const areasSemSetor = state.areas.filter(a=>!a.setorId).length;
  const maquinasSemArea = state.maquinas.filter(m=>!m.areaId).length;
  const cobertura = state.maquinas.length ? ((state.maquinas.length - maquinasSemArea) / state.maquinas.length) * 100 : 0;

  const statusEq = capacidadeTotal ? (horasHoje / capacidadeTotal <= 0.65 ? "folga" : horasHoje / capacidadeTotal <= 0.9 ? "atenção" : "crítico") : "estável";

  const openStatuses = ["aberta","em_atendimento"];
  const abertas = pend.filter(p=>openStatuses.includes(String(p.status || "").toLowerCase())).length;
  const concluidas = pend.filter(p=>String(p.status || "").toLowerCase()==="concluida").length;
  const pausadas = pend.filter(p=>String(p.status || "").toLowerCase()==="pausada").length;
  const naoConcluidas = pend.filter(p=>String(p.status || "").toLowerCase()==="nao_concluida").length;
  const aguardandoMaterial = pend.filter(p=>String(p.materialStatus || "").toLowerCase().includes("material")).length;
  const seguranca = pend.filter(p=>String(p.tipo || "").toLowerCase()==="seguranca").length;

  const usados = [];
  pend.forEach(p=>{
    (p.materiais || []).forEach(m=>{
      if(typeof m === "string") usados.push(m);
      else usados.push(m.codigo || m.descricao || m.id || "");
    });
  });
  const unicosUsados = new Set(usados.filter(Boolean)).size;
  const pendenciasComMat = pend.filter(p=>(p.materiais||[]).length>0).length;
  const codigosBase = new Set(state.materiais.map(m=>getMaterialCode(m)));
  const comUso = [...new Set(usados.filter(Boolean))].filter(c=>codigosBase.has(c)).length;

  const gestores = allUsers.filter(u=>String(u.role||"").startsWith("gestor")).length;
  const manutentores = allUsers.filter(u=>String(u.role||"")==="manutentor").length;
  const semSetor = allUsers.filter(u=>!(u.setorPrincipalId||u.setorId)).length;
  const semArea = allUsers.filter(u=>!(u.areaPadrinhoId)).length;

  const hasTestWord = v => /teste/i.test(String(v || ""));
  const pendenciasTeste = state.pendencias.filter(p=>hasTestWord(p.atividade) || hasTestWord(p.descricao) || hasTestWord(p.setorNome) || hasTestWord(p.areaNome) || hasTestWord(p.maquinaNome)).length;
  const tasksTeste = state.tasks.filter(t=>hasTestWord(t.titulo) || hasTestWord(t.descricao)).length;
  const usersTeste = state.users.filter(u=>hasTestWord(u.nome) || hasTestWord(u.email)).length;
  const materiaisTeste = state.materiais.filter(m=>hasTestWord(getMaterialCode(m)) || hasTestWord(getMaterialDesc(m))).length;

  return {
    dashboard: {
      totalPend: pend.length,
      seguranca,
      naoConcluidas,
      tasksHoje: tasksHoje.length,
      setores: state.setores.length,
      areas: state.areas.length,
      maquinas: state.maquinas.length,
      materiais: state.materiais.length
    },
    pendencias: {
      total: pend.length,
      abertas,
      concluidas,
      pausadas,
      aguardandoMaterial,
      naoConcluidas
    },
    programacao: {
      tasksHoje: tasksHoje.length,
      horasHoje,
      manutentores: manutentoresHoje.length,
      sobrecarregados,
      livres,
      capacidadePct: (horasHoje / capacidadeTotal) * 100,
      capacidadeStatus: statusEq
    },
    estrutura: {
      setores: state.setores.length,
      areas: state.areas.length,
      maquinas: state.maquinas.length,
      areasSemSetor,
      maquinasSemArea,
      cobertura
    },
    usuarios: {
      total: allUsers.length,
      gestores,
      manutentores,
      semSetor,
      semArea
    },
    materiais: {
      total: state.materiais.length,
      comUso,
      aguardandoMaterial,
      unicosUsados,
      pendenciasComMat
    },
    teste: {
      total: pendenciasTeste + tasksTeste + usersTeste + materiaisTeste,
      pendenciasTeste,
      tasksTeste,
      usersTeste,
      materiaisTeste,
      status: (pendenciasTeste + tasksTeste + usersTeste + materiaisTeste) ? "ativo" : "limpo"
    }
  };
}
function renderCarouselLiveData(){
  const map = buildCarouselLiveMetrics();
  document.querySelectorAll(".carousel-card").forEach(card=>{
    const view = card.dataset.view;
    const visual = card.querySelector(".carousel-visual");
    if(!visual || !map[view]) return;
    visual.innerHTML = cardHtml(view, map[view]);
  });
}

document.addEventListener('DOMContentLoaded', ()=> setTimeout(renderCarouselLiveData, 300));


// ===== 31.0.2 BUSCA INTELIGENTE DE MATERIAIS CORRIGIDA =====
function matCacheKey3102(){ return "prometeon_materials_cache_v3102"; }

function saveMaterialsCache3102(rows){
  try{
    if(Array.isArray(rows) && rows.length){
      localStorage.setItem(matCacheKey3102(), JSON.stringify(rows));
    }
  }catch(e){}
}
function loadMaterialsCache3102(){
  try{
    return JSON.parse(localStorage.getItem(matCacheKey3102()) || "[]");
  }catch(e){
    return [];
  }
}
function materialBaseRows3102(){
  const live = Array.isArray(state.materiais) ? state.materiais : [];
  if(live.length){
    saveMaterialsCache3102(live);
    return live;
  }
  return loadMaterialsCache3102();
}
function matCode3102(m){
  return String(m?.codigo || m?.code || m?.cod || m?.materialCodigo || m?.sku || m?.id || "-").trim();
}
function matName3102(m){
  return String(m?.nome || m?.descricao || m?.description || m?.desc || m?.materialNome || "Sem descrição").trim();
}
function matUnit3102(m){
  return String(m?.unidade || m?.unit || m?.um || "UN").trim();
}
function inferCategory3102(text){
  const t = String(text || "").toLowerCase();
  if(t.includes("rol")) return "Rolamentos";
  if(t.includes("paraf")) return "Parafusos";
  if(t.includes("porca")) return "Porcas";
  if(t.includes("o-ring") || t.includes("oring")) return "O-rings";
  if(t.includes("retentor")) return "Retentores";
  if(t.includes("correia")) return "Correias";
  if(t.includes("polia")) return "Polias";
  if(t.includes("válvula") || t.includes("valvula")) return "Válvulas";
  if(t.includes("sensor")) return "Sensores";
  if(t.includes("relé") || t.includes("rele")) return "Relés";
  if(t.includes("resist")) return "Resistências";
  return "Outros";
}
function category3102(m){
  return String(m?.categoria || m?.category || m?.grupo || "").trim() || inferCategory3102(`${matCode3102(m)} ${matName3102(m)}`);
}
function firstNonEmpty3102(m, keys){
  for(const k of keys){
    const v = m?.[k];
    if(v !== undefined && v !== null && String(v).trim() !== "") return String(v).trim();
  }
  return "";
}
function parseTechnicalFromText3102(name){
  const n = String(name || "");
  const upper = n.toUpperCase();

  const roscaMatch = upper.match(/\b(M\d+(?:[Xx]\d+(?:[.,]\d+)?)?)\b|\b(NC ?\d+\/\d+)\b|\b(W ?\d+\/\d+)\b/);
  const compMatch = upper.match(/\bX\s*(\d{1,4}(?:[.,]\d+)?)\s*MM\b|\bCOMP(?:RIMENTO)?\s*(\d{1,4}(?:[.,]\d+)?)\b/);
  const diamMatch = upper.match(/\bØ\s*(\d{1,4}(?:[.,]\d+)?)\b|\bDIA(?:METRO)?\s*(\d{1,4}(?:[.,]\d+)?)\b/);
  const wattMatch = upper.match(/\b(\d{1,5})\s*W\b/);
  const voltMatch = upper.match(/\b(\d{2,4})\s*V\b/);

  let tipo = "";
  if(/ALLEN/.test(upper)) tipo = "Allen";
  else if(/SEXTAV/.test(upper)) tipo = "Sextavado";
  else if(/PHILIPS/.test(upper)) tipo = "Philips";
  else if(/FENDA/.test(upper)) tipo = "Fenda";

  return {
    tipo,
    rosca: roscaMatch ? (roscaMatch[1] || roscaMatch[2] || roscaMatch[3] || "") : "",
    diametro: firstNonEmpty3102({v1: diamMatch?.[1], v2: diamMatch?.[2]}, ["v1","v2"]),
    comprimento: firstNonEmpty3102({v1: compMatch?.[1], v2: compMatch?.[2]}, ["v1","v2"]),
    potencia: wattMatch ? wattMatch[1] : "",
    tensao: voltMatch ? voltMatch[1] : ""
  };
}
function normalizeMaterials3102(){
  const base = materialBaseRows3102();
  state._m3102 = (base || []).map(m => {
    const parsed = parseTechnicalFromText3102(matName3102(m));
    return {
      ...m,
      id: m.id || matCode3102(m),
      codigo: matCode3102(m),
      nome: matName3102(m),
      unidade: matUnit3102(m),
      categoria: category3102(m),
      tipo: firstNonEmpty3102(m, ["tipo","subtipo","cabeca","headType"]) || parsed.tipo,
      rosca: firstNonEmpty3102(m, ["rosca","thread","bitola"]) || parsed.rosca,
      diametro: firstNonEmpty3102(m, ["diametro","diameter"]) || parsed.diametro,
      comprimento: firstNonEmpty3102(m, ["comprimento","length","comp"]) || parsed.comprimento,
      diametroInterno: firstNonEmpty3102(m, ["diametroInterno","diInterno"]),
      diametroExterno: firstNonEmpty3102(m, ["diametroExterno","deExterno"]),
      largura: firstNonEmpty3102(m, ["largura"]),
      perfil: firstNonEmpty3102(m, ["perfil"]),
      material: firstNonEmpty3102(m, ["material"]),
      potencia: firstNonEmpty3102(m, ["potencia"]) || parsed.potencia,
      tensao: firstNonEmpty3102(m, ["tensao","voltagem"]) || parsed.tensao
    };
  });
  return state._m3102;
}
function cfgCategory3102(category){
  const cat = String(category || "");
  if(cat === "Parafusos"){
    return [
      {key:"tipo", label:"Tipo", kind:"select"},
      {key:"rosca", label:"Rosca", kind:"text", placeholder:"M8, NC 3/8, W 1/2"},
      {key:"diametro", label:"Diâmetro", kind:"text"},
      {key:"comprimento", label:"Comprimento", kind:"text"}
    ];
  }
  if(cat === "Rolamentos"){
    return [
      {key:"diametroInterno", label:"Diâmetro interno", kind:"text"},
      {key:"diametroExterno", label:"Diâmetro externo", kind:"text"},
      {key:"largura", label:"Largura", kind:"text"}
    ];
  }
  if(cat === "O-rings" || cat === "Retentores"){
    return [
      {key:"diametroInterno", label:"Diâmetro interno", kind:"text"},
      {key:"diametroExterno", label:"Diâmetro externo", kind:"text"},
      {key:"perfil", label:"Perfil", kind:"text"},
      {key:"material", label:"Material", kind:"text"}
    ];
  }
  if(cat === "Correias"){
    return [
      {key:"tipo", label:"Tipo", kind:"text"},
      {key:"comprimento", label:"Comprimento", kind:"text"},
      {key:"perfil", label:"Perfil", kind:"text"}
    ];
  }
  if(cat === "Resistências"){
    return [
      {key:"potencia", label:"Potência (W)", kind:"text"},
      {key:"tensao", label:"Tensão (V)", kind:"text"}
    ];
  }
  return [];
}
function renderTechFilters3102(){
  const wrap = el("taskMaterialTechFilters");
  const catSel = el("taskMaterialCategorySelect");
  if(!wrap || !catSel) return;
  const conf = cfgCategory3102(catSel.value || "");
  if(!conf.length){
    wrap.innerHTML = `<div class="helper-text">Nenhum filtro técnico específico para esta categoria.</div>`;
    return;
  }
  const rows = state._m3102 || [];
  wrap.innerHTML = conf.map(f => {
    if(f.kind === "select"){
      const opts = [...new Set(rows.filter(m => !catSel.value || m.categoria === catSel.value).map(m => String(m[f.key] || "").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
      return `<label>${safe(f.label)}</label><select id="m3102_${safe(f.key)}"><option value="">Todos</option>${opts.map(v=>`<option value="${safe(v)}">${safe(v)}</option>`).join("")}</select>`;
    }
    return `<label>${safe(f.label)}</label><input id="m3102_${safe(f.key)}" type="text" placeholder="${safe(f.placeholder || "")}" />`;
  }).join("");
}
function currentTechFilters3102(){
  const catSel = el("taskMaterialCategorySelect");
  const conf = cfgCategory3102(catSel?.value || "");
  const out = {};
  conf.forEach(f => out[f.key] = String(el(`m3102_${f.key}`)?.value || "").trim().toLowerCase());
  return out;
}
function materialMetaText3102(m){
  const parts = [m.unidade, m.categoria];
  if(m.tipo) parts.push(m.tipo);
  if(m.rosca) parts.push(m.rosca);
  if(m.diametroInterno) parts.push(`DI ${m.diametroInterno}`);
  if(m.diametroExterno) parts.push(`DE ${m.diametroExterno}`);
  if(m.diametro && !m.diametroExterno) parts.push(`Ø ${m.diametro}`);
  if(m.largura) parts.push(`Larg ${m.largura}`);
  if(m.comprimento) parts.push(`Comp ${m.comprimento}`);
  if(m.perfil) parts.push(m.perfil);
  if(m.material) parts.push(m.material);
  if(m.potencia) parts.push(`${m.potencia}W`);
  if(m.tensao) parts.push(`${m.tensao}V`);
  return parts.filter(Boolean).join(" • ");
}
function queryMaterials3102(){
  normalizeMaterials3102();
  const rowsBase = (state._m3102 || []).slice();
  const search = String(el("taskMaterialSearch")?.value || "").trim().toLowerCase();
  const category = String(el("taskMaterialCategorySelect")?.value || "");
  const filters = currentTechFilters3102();

  let rows = rowsBase;
  if(category) rows = rows.filter(m => m.categoria === category);

  Object.entries(filters).forEach(([k,v]) => {
    if(!v) return;
    rows = rows.filter(m => String(m[k] || "").toLowerCase().includes(v));
  });

  if(!search) return rows.slice(0, 60);

  const tokens = search.split(/\s+/).filter(Boolean);
  return rows.map(m => {
    const code = String(m.codigo || "").toLowerCase();
    const name = String(m.nome || "").toLowerCase();
    const cat = String(m.categoria || "").toLowerCase();
    const meta = materialMetaText3102(m).toLowerCase();
    let score = 0;
    if(code === search) score += 30;
    if(code.includes(search)) score += 15;
    if(name.startsWith(search)) score += 12;
    if(name.includes(search)) score += 10;
    if(cat.includes(search)) score += 5;
    if(meta.includes(search)) score += 4;
    tokens.forEach(t => {
      if(code.includes(t)) score += 5;
      if(name.includes(t)) score += 4;
      if(cat.includes(t)) score += 2;
      if(meta.includes(t)) score += 2;
    });
    return {...m, _score: score};
  }).filter(m => m._score > 0)
    .sort((a,b)=> b._score - a._score || String(a.nome || "").localeCompare(String(b.nome || ""), "pt-BR"))
    .slice(0, 60);
}
window.pickTaskMaterial3102 = function(id){
  normalizeMaterials3102();
  const m = (state._m3102 || []).find(x => String(x.id) === String(id));
  if(!m) return;
  const sel = el("taskMaterialSelect");
  const picked = el("taskMaterialPicked");
  if(sel) sel.innerHTML = `<option value="${safe(String(m.id))}">${safe(m.codigo)} • ${safe(m.nome)}</option>`;
  if(picked) picked.textContent = `${m.codigo} • ${m.nome}`;
  if(el("taskMaterialQty")) el("taskMaterialQty").value = "1";
};
function renderMaterialResults3102(){
  const results = el("taskMaterialSearchResults");
  const debug = el("taskMaterialDebug");
  if(!results) return;
  const rows = queryMaterials3102();
  results.innerHTML = rows.map(m => `
    <div class="item" onclick="window.pickTaskMaterial3102('${safe(String(m.id))}')">
      <strong>${safe(m.codigo)}</strong>
      <div>${safe(m.nome)}</div>
      <div class="helper-text">${safe(materialMetaText3102(m))}</div>
    </div>
  `).join("") || `<div class="helper-text">Nenhum material encontrado.</div>`;
  if(debug){
    const total = (state._m3102 || []).length;
    const cats = new Set((state._m3102 || []).map(m => m.categoria)).size;
    debug.textContent = `Materiais: ${total} • categorias: ${cats} • resultados: ${rows.length}`;
  }
}
function renderMaterialCategories3102(){
  normalizeMaterials3102();
  const sel = el("taskMaterialCategorySelect");
  if(!sel) return;
  const counts = {};
  (state._m3102 || []).forEach(m => counts[m.categoria] = (counts[m.categoria] || 0) + 1);
  const ordered = Object.keys(counts).sort((a,b)=>a.localeCompare(b, "pt-BR"));
  const current = sel.value || "";
  sel.innerHTML = `<option value="">Todos (${(state._m3102 || []).length})</option>` + ordered.map(cat => `<option value="${safe(cat)}">${safe(cat)} (${counts[cat] || 0})</option>`).join("");
  if(current && counts[current]) sel.value = current;
}
function addSelectedMaterial3102(){
  normalizeMaterials3102();
  const id = String(el("taskMaterialSelect")?.value || "");
  const qty = Math.max(1, Number(el("taskMaterialQty")?.value || 1));
  if(!id) return;
  const m = (state._m3102 || []).find(x => String(x.id) === id);
  if(!m) return;
  if((state.selectedMaterials || []).some(x => String(x.codigo || "") === String(m.codigo))) return;
  state.selectedMaterials.push({
    codigo: m.codigo,
    descricao: m.nome,
    nome: m.nome,
    categoria: m.categoria,
    quantidade: qty
  });
  renderSelectedMaterials();
}
function clearSelectedMaterials3102(){
  state.selectedMaterials = [];
  renderSelectedMaterials();
  const sel = el("taskMaterialSelect");
  if(sel) sel.innerHTML = `<option value="">Nenhum material selecionado</option>`;
  const picked = el("taskMaterialPicked");
  if(picked) picked.textContent = "⬇ Toque em um material para selecionar";
}
function bindMaterialEngine3102(){
  const search = el("taskMaterialSearch");
  const catSel = el("taskMaterialCategorySelect");
  const btnToggle = el("btnToggleTaskFilters");
  const btnApply = el("btnApplyTaskMaterialFilters");
  const btnClear = el("btnClearTaskMaterialFilters");
  const btnAdd = el("btnAddTaskMaterial");
  const btnClearM = el("btnClearTaskMaterials");
  const wrap = el("taskMaterialTechFiltersWrap");
  const techWrap = el("taskMaterialTechFilters");

  if(!search || !catSel || !btnAdd) return;
  if(search.dataset.bind3102 === "1") return;
  search.dataset.bind3102 = "1";

  search.addEventListener("input", renderMaterialResults3102);
  catSel.addEventListener("change", () => {
    renderTechFilters3102();
    renderMaterialResults3102();
  });
  btnToggle?.addEventListener("click", () => wrap?.classList.toggle("hidden"));
  btnApply?.addEventListener("click", renderMaterialResults3102);
  btnClear?.addEventListener("click", () => {
    techWrap?.querySelectorAll("input,select").forEach(n => n.value = "");
    renderMaterialResults3102();
  });
  techWrap?.addEventListener("input", renderMaterialResults3102);
  techWrap?.addEventListener("change", renderMaterialResults3102);
  btnAdd.addEventListener("click", addSelectedMaterial3102);
  btnClearM?.addEventListener("click", clearSelectedMaterials3102);
}
function ensureMaterialEngine3102(){
  normalizeMaterials3102();
  renderMaterialCategories3102();
  renderTechFilters3102();
  renderMaterialResults3102();
  bindMaterialEngine3102();
}

(function installMaterialOverrides3102(){
  const __origLoad3102 = loadCollections;
  loadCollections = async function(){
    await __origLoad3102();
    try{ saveMaterialsCache3102(state.materiais || []); }catch(e){}
    ensureMaterialEngine3102();
  };

  const __origSetView3102 = setView;
  setView = function(view){
    __origSetView3102(view);
    if(view === "pendencias"){
      setTimeout(ensureMaterialEngine3102, 0);
      setTimeout(ensureMaterialEngine3102, 300);
    }
  };

  const __origRenderAll3102 = renderAll;
  renderAll = function(){
    __origRenderAll3102();
    ensureMaterialEngine3102();
  };

  document.addEventListener("DOMContentLoaded", () => {
    setTimeout(ensureMaterialEngine3102, 100);
    setTimeout(ensureMaterialEngine3102, 500);
  });
})();


// ===== 31.0.3 ENGINE DE MATERIAIS FORÇADO =====
function m303_code(m){ return String(m?.codigo || m?.code || m?.cod || m?.materialCodigo || m?.id || "-").trim(); }
function m303_name(m){ return String(m?.nome || m?.descricao || m?.description || m?.desc || m?.materialNome || "Sem descrição").trim(); }
function m303_unit(m){ return String(m?.unidade || m?.unit || "PC").trim(); }
function m303_inferCategory(text){
  const t = String(text || "").toLowerCase();
  if(t.includes("rol")) return "Rolamentos";
  if(t.includes("paraf")) return "Parafusos";
  if(t.includes("porca")) return "Porcas";
  if(t.includes("o-ring") || t.includes("oring")) return "O-rings";
  if(t.includes("retentor")) return "Retentores";
  if(t.includes("correia")) return "Correias";
  if(t.includes("polia")) return "Polias";
  if(t.includes("válvula") || t.includes("valvula")) return "Válvulas";
  if(t.includes("sensor")) return "Sensores";
  if(t.includes("relé") || t.includes("rele")) return "Relés";
  if(t.includes("resist")) return "Resistências";
  return "Outros";
}
function m303_parse(name){
  const u = String(name || "").toUpperCase();
  const rosca = (u.match(/\b(M\d+(?:[Xx]\d+(?:[.,]\d+)?)?)\b|\b(NC ?\d+\/\d+)\b|\b(W ?\d+\/\d+)\b/) || [])[1] || "";
  const rosca2 = rosca || (u.match(/\b(NC ?\d+\/\d+)\b|\b(W ?\d+\/\d+)\b/) || [])[1] || "";
  const comp = ((u.match(/\bX\s*(\d{1,4}(?:[.,]\d+)?)\s*MM\b/) || [])[1]) || "";
  const pot = ((u.match(/\b(\d{1,5})\s*W\b/) || [])[1]) || "";
  const tens = ((u.match(/\b(\d{2,4})\s*V\b/) || [])[1]) || "";
  let tipo = "";
  if(/ALLEN/.test(u)) tipo = "Allen";
  else if(/SEXTAV/.test(u)) tipo = "Sextavado";
  else if(/PHILIPS/.test(u)) tipo = "Philips";
  else if(/FENDA/.test(u)) tipo = "Fenda";
  return {tipo, rosca: rosca2, comprimento: comp, potencia: pot, tensao: tens};
}
function m303_norm(m){
  const p = m303_parse(m303_name(m));
  return {
    ...m,
    id: String(m?.id || m303_code(m)),
    codigo: m303_code(m),
    nome: m303_name(m),
    unidade: m303_unit(m),
    categoria: String(m?.categoria || m?.category || m?.grupo || "").trim() || m303_inferCategory(`${m303_code(m)} ${m303_name(m)}`),
    tipo: String(m?.tipo || m?.subtipo || m?.cabeca || "").trim() || p.tipo,
    rosca: String(m?.rosca || m?.thread || m?.bitola || "").trim() || p.rosca,
    diametro: String(m?.diametro || "").trim(),
    comprimento: String(m?.comprimento || m?.length || m?.comp || "").trim() || p.comprimento,
    diametroInterno: String(m?.diametroInterno || m?.diInterno || "").trim(),
    diametroExterno: String(m?.diametroExterno || m?.deExterno || "").trim(),
    largura: String(m?.largura || "").trim(),
    perfil: String(m?.perfil || "").trim(),
    material: String(m?.material || "").trim(),
    potencia: String(m?.potencia || "").trim() || p.potencia,
    tensao: String(m?.tensao || m?.voltagem || "").trim() || p.tensao
  };
}
function m303_filterConfig(cat){
  if(cat === "Parafusos") return [
    {key:"tipo", label:"Tipo", kind:"select"},
    {key:"rosca", label:"Rosca", kind:"text", placeholder:"M8, NC 3/8, W 1/2"},
    {key:"diametro", label:"Diâmetro", kind:"text"},
    {key:"comprimento", label:"Comprimento", kind:"text"},
  ];
  if(cat === "Rolamentos") return [
    {key:"diametroInterno", label:"Diâmetro interno", kind:"text"},
    {key:"diametroExterno", label:"Diâmetro externo", kind:"text"},
    {key:"largura", label:"Largura", kind:"text"},
  ];
  if(cat === "O-rings" || cat === "Retentores") return [
    {key:"diametroInterno", label:"Diâmetro interno", kind:"text"},
    {key:"diametroExterno", label:"Diâmetro externo", kind:"text"},
    {key:"perfil", label:"Perfil", kind:"text"},
    {key:"material", label:"Material", kind:"text"},
  ];
  if(cat === "Correias") return [
    {key:"tipo", label:"Tipo", kind:"text"},
    {key:"comprimento", label:"Comprimento", kind:"text"},
    {key:"perfil", label:"Perfil", kind:"text"},
  ];
  if(cat === "Resistências") return [
    {key:"potencia", label:"Potência (W)", kind:"text"},
    {key:"tensao", label:"Tensão (V)", kind:"text"},
  ];
  return [];
}
function m303_meta(m){
  const parts = [m.unidade, m.categoria];
  if(m.tipo) parts.push(m.tipo);
  if(m.rosca) parts.push(m.rosca);
  if(m.diametroInterno) parts.push(`DI ${m.diametroInterno}`);
  if(m.diametroExterno) parts.push(`DE ${m.diametroExterno}`);
  if(m.diametro && !m.diametroExterno) parts.push(`Ø ${m.diametro}`);
  if(m.largura) parts.push(`Larg ${m.largura}`);
  if(m.comprimento) parts.push(`Comp ${m.comprimento}`);
  if(m.perfil) parts.push(m.perfil);
  if(m.material) parts.push(m.material);
  if(m.potencia) parts.push(`${m.potencia}W`);
  if(m.tensao) parts.push(`${m.tensao}V`);
  return parts.filter(Boolean).join(" • ");
}
async function m303_loadFresh(){
  try{
    if(!db || !auth || !auth.currentUser) return;
    const snap = await db.collection("materiais").get();
    const rows = snap.docs.map(d => ({id:d.id, ...d.data()}));
    if(rows.length){
      state.materiais = rows;
      localStorage.setItem("prometeon_m303_cache", JSON.stringify(rows));
    }
  }catch(e){}
}
function m303_loadCache(){
  try{
    const rows = JSON.parse(localStorage.getItem("prometeon_m303_cache") || "[]");
    if(Array.isArray(rows) && rows.length && (!state.materiais || !state.materiais.length)){
      state.materiais = rows;
    }
  }catch(e){}
}
function m303_rows(){
  m303_loadCache();
  state._m303 = (Array.isArray(state.materiais) ? state.materiais : []).map(m303_norm);
  return state._m303;
}
function m303_renderCategories(){
  const rows = m303_rows();
  const sel = el("taskMaterialCategorySelect");
  if(!sel) return;
  const counts = {};
  rows.forEach(r => counts[r.categoria] = (counts[r.categoria] || 0) + 1);
  const current = sel.value || "";
  const ordered = Object.keys(counts).sort((a,b)=>a.localeCompare(b,"pt-BR"));
  sel.innerHTML = `<option value="">Todos (${rows.length})</option>` + ordered.map(c => `<option value="${safe(c)}">${safe(c)} (${counts[c]})</option>`).join("");
  if(current && counts[current]) sel.value = current;
}
function m303_renderTechFilters(){
  const wrap = el("taskMaterialTechFilters");
  const sel = el("taskMaterialCategorySelect");
  if(!wrap || !sel) return;
  const cat = sel.value || "";
  const conf = m303_filterConfig(cat);
  const rows = m303_rows().filter(r => !cat || r.categoria === cat);
  if(!conf.length){
    wrap.innerHTML = `<div class="helper-text">Nenhum filtro técnico específico para esta categoria.</div>`;
    return;
  }
  wrap.innerHTML = conf.map(f => {
    if(f.kind === "select"){
      const opts = [...new Set(rows.map(r => String(r[f.key] || "").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
      return `<label>${safe(f.label)}</label><select id="m303_${safe(f.key)}"><option value="">Todos</option>${opts.map(v=>`<option value="${safe(v)}">${safe(v)}</option>`).join("")}</select>`;
    }
    return `<label>${safe(f.label)}</label><input id="m303_${safe(f.key)}" type="text" placeholder="${safe(f.placeholder || "")}" />`;
  }).join("");
}
function m303_filters(){
  const cat = String(el("taskMaterialCategorySelect")?.value || "");
  const conf = m303_filterConfig(cat);
  const out = {};
  conf.forEach(f => out[f.key] = String(el(`m303_${f.key}`)?.value || "").trim().toLowerCase());
  return out;
}
function m303_query(){
  const rows = m303_rows().slice();
  const q = String(el("taskMaterialSearch")?.value || "").trim().toLowerCase();
  const cat = String(el("taskMaterialCategorySelect")?.value || "");
  const filters = m303_filters();
  let out = rows;
  if(cat) out = out.filter(r => r.categoria === cat);
  Object.entries(filters).forEach(([k,v]) => {
    if(!v) return;
    out = out.filter(r => String(r[k] || "").toLowerCase().includes(v));
  });
  if(!q) return out.slice(0, 60);
  const tokens = q.split(/\s+/).filter(Boolean);
  return out.map(r => {
    const code = r.codigo.toLowerCase();
    const name = r.nome.toLowerCase();
    const catTxt = r.categoria.toLowerCase();
    const meta = m303_meta(r).toLowerCase();
    let s = 0;
    if(code === q) s += 50;
    if(code.includes(q)) s += 20;
    if(name.startsWith(q)) s += 15;
    if(name.includes(q)) s += 12;
    if(catTxt.includes(q)) s += 6;
    if(meta.includes(q)) s += 5;
    tokens.forEach(t => {
      if(code.includes(t)) s += 7;
      if(name.includes(t)) s += 5;
      if(catTxt.includes(t)) s += 3;
      if(meta.includes(t)) s += 2;
    });
    return {...r, _s:s};
  }).filter(r => r._s > 0).sort((a,b)=> b._s - a._s || a.nome.localeCompare(b.nome,"pt-BR")).slice(0, 60);
}
window.pickTaskMaterial = function(id){
  const rows = m303_rows();
  const m = rows.find(r => String(r.id) === String(id));
  if(!m) return;
  const picked = el("taskMaterialPicked");
  const sel = el("taskMaterialSelect");
  if(picked) picked.textContent = `${m.codigo} • ${m.nome}`;
  if(sel) sel.innerHTML = `<option value="${safe(String(m.id))}">${safe(m.codigo)} • ${safe(m.nome)}</option>`;
  document.querySelectorAll("#taskMaterialSearchResults .item").forEach(n => n.classList.remove("selected"));
  document.querySelector(`#taskMaterialSearchResults .item[data-id="${CSS.escape(String(id))}"]`)?.classList.add("selected");
}
function m303_renderResults(){
  const rows = m303_query();
  const box = el("taskMaterialSearchResults");
  const debug = el("taskMaterialDebug");
  if(!box) return;
  box.innerHTML = rows.map(m => `
    <div class="item" data-id="${safe(String(m.id))}" onclick="window.pickTaskMaterial('${safe(String(m.id))}')">
      <strong>${safe(m.codigo)}</strong>
      <div>${safe(m.nome)}</div>
      <div class="helper-text">${safe(m303_meta(m))}</div>
    </div>
  `).join("") || `<div class="helper-text">Nenhum material encontrado.</div>`;
  if(debug){
    const rowsAll = m303_rows();
    const cats = new Set(rowsAll.map(r => r.categoria));
    debug.textContent = `base: ${rowsAll.length} • categorias: ${cats.size} • exibidos: ${rows.length}`;
  }
}
function m303_addSelected(){
  const id = String(el("taskMaterialSelect")?.value || "");
  if(!id) return;
  const rows = m303_rows();
  const m = rows.find(r => String(r.id) === id);
  if(!m) return;
  const qty = Math.max(1, Number(el("taskMaterialQty")?.value || 1));
  const exists = (state.selectedMaterials || []).some(x => String(x.codigo || "") === String(m.codigo));
  if(exists) return;
  state.selectedMaterials.push({
    codigo: m.codigo,
    descricao: m.nome,
    nome: m.nome,
    categoria: m.categoria,
    quantidade: qty
  });
  renderSelectedMaterials();
}
function m303_clearSelected(){
  state.selectedMaterials = [];
  renderSelectedMaterials();
  if(el("taskMaterialPicked")) el("taskMaterialPicked").textContent = "⬇ Toque em um material para selecionar";
  if(el("taskMaterialSelect")) el("taskMaterialSelect").innerHTML = `<option value="">Nenhum material selecionado</option>`;
}
function m303_bind(){
  const search = el("taskMaterialSearch");
  if(!search || search.dataset.m303 === "1") return;
  search.dataset.m303 = "1";
  el("taskMaterialSearch")?.addEventListener("input", m303_renderResults);
  el("taskMaterialCategorySelect")?.addEventListener("change", ()=>{ m303_renderTechFilters(); m303_renderResults(); });
  el("btnToggleTaskFilters")?.addEventListener("click", ()=> el("taskMaterialTechFiltersWrap")?.classList.toggle("hidden"));
  el("btnApplyTaskMaterialFilters")?.addEventListener("click", m303_renderResults);
  el("btnClearTaskMaterialFilters")?.addEventListener("click", ()=>{
    el("taskMaterialTechFilters")?.querySelectorAll("input,select").forEach(n => n.value = "");
    m303_renderResults();
  });
  el("taskMaterialTechFilters")?.addEventListener("input", m303_renderResults);
  el("taskMaterialTechFilters")?.addEventListener("change", m303_renderResults);
  el("btnAddTaskMaterial")?.addEventListener("click", m303_addSelected);
  el("btnClearTaskMaterials")?.addEventListener("click", m303_clearSelected);
}
async function ensureMaterialEngine303(){
  await m303_loadFresh();
  m303_rows();
  m303_renderCategories();
  m303_renderTechFilters();
  m303_renderResults();
  m303_bind();
}
document.addEventListener("DOMContentLoaded", ()=>{
  setTimeout(ensureMaterialEngine303, 150);
  setTimeout(ensureMaterialEngine303, 800);
});


// ===== 31.0.4 BUSCA INTELIGENTE + SEED AUTOMÁTICO =====
const MATERIALS_SEED_3104 = [{"codigo": "910017539", "nome": "PARAFUSO ALLEN M12 X 100 MM", "categoria": "Parafusos", "unidade": "PC", "tipo": "Allen", "rosca": "M12", "comprimento": "100"}, {"codigo": "910054816", "nome": "PARAFUSO SEXTAVADO M8 X 30 MM", "categoria": "Parafusos", "unidade": "PC", "tipo": "Sextavado", "rosca": "M8", "comprimento": "30"}, {"codigo": "910054801", "nome": "PARAFUSO ALLEN M10 X 60 MM", "categoria": "Parafusos", "unidade": "PC", "tipo": "Allen", "rosca": "M10", "comprimento": "60"}, {"codigo": "910041714", "nome": "PORCA M8 SEXTAVADA", "categoria": "Porcas", "unidade": "PC", "rosca": "M8"}, {"codigo": "910016234", "nome": "ROLAMENTO 6205 ZZ", "categoria": "Rolamentos", "unidade": "PC", "diametroInterno": "25", "diametroExterno": "52", "largura": "15"}, {"codigo": "910013247", "nome": "RETENTOR 35 X 52 X 7", "categoria": "Retentores", "unidade": "PC", "diametroInterno": "35", "diametroExterno": "52", "largura": "7"}, {"codigo": "910020025", "nome": "O-RING 32 X 3 NBR", "categoria": "O-rings", "unidade": "PC", "diametroInterno": "32", "perfil": "3", "material": "NBR"}, {"codigo": "910020026", "nome": "CORREIA A-45", "categoria": "Correias", "unidade": "PC", "tipo": "A", "comprimento": "45", "perfil": "A"}, {"codigo": "910020027", "nome": "POLIA 2 CANAIS A", "categoria": "Polias", "unidade": "PC", "perfil": "A"}, {"codigo": "910020028", "nome": "VALVULA SOLENOIDE 220V", "categoria": "Válvulas", "unidade": "PC", "tensao": "220"}, {"codigo": "910020029", "nome": "SENSOR INDUTIVO M12 24V", "categoria": "Sensores", "unidade": "PC", "rosca": "M12", "tensao": "24"}, {"codigo": "910020030", "nome": "RELE 24V 10A", "categoria": "Relés", "unidade": "PC", "tensao": "24"}, {"codigo": "910020031", "nome": "RESISTENCIA TUBULAR 250W 220V", "categoria": "Resistências", "unidade": "PC", "potencia": "250", "tensao": "220"}];

function m3104_mergeSeed(){
  const current = Array.isArray(state.materiais) ? state.materiais.slice() : [];
  const map = new Map();
  MATERIALS_SEED_3104.forEach(m => map.set(String(m.codigo), {...m, id: m.codigo}));
  current.forEach(m => {
    const codigo = String(m?.codigo || m?.id || "");
    if(codigo) map.set(codigo, {id: codigo, ...m});
  });
  state.materiais = Array.from(map.values());
  try {
    localStorage.setItem("prometeon_m303_cache", JSON.stringify(state.materiais));
  } catch(e) {}
}

async function ensureMaterialEngine3104(){
  try {
    await ensureMaterialEngine303();
  } catch(e) {}
  m3104_mergeSeed();
  try { m303_rows(); } catch(e) {}
  try { m303_renderCategories(); } catch(e) {}
  try { m303_renderTechFilters(); } catch(e) {}
  try { m303_renderResults(); } catch(e) {}
  try { m303_bind(); } catch(e) {}
}

(function installMaterialSeed3104(){
  const oldLoadCollections3104 = loadCollections;
  loadCollections = async function(){
    await oldLoadCollections3104();
    m3104_mergeSeed();
  };

  const oldRenderAll3104 = renderAll;
  renderAll = function(){
    oldRenderAll3104();
    ensureMaterialEngine3104();
  };

  const oldSetView3104 = setView;
  setView = function(view){
    oldSetView3104(view);
    if(view === "pendencias"){
      setTimeout(ensureMaterialEngine3104, 0);
      setTimeout(ensureMaterialEngine3104, 300);
      setTimeout(ensureMaterialEngine3104, 900);
    }
  };

  document.addEventListener("DOMContentLoaded", () => {
    setTimeout(ensureMaterialEngine3104, 150);
    setTimeout(ensureMaterialEngine3104, 700);
    setTimeout(ensureMaterialEngine3104, 1400);
  });
})();


// ===== 31.0.5 layout de materiais semelhante à versão 22.9.x =====
function ensureMaterialLegacyUI3105(){
  const search = el("taskMaterialSearch");
  const category = el("taskMaterialCategorySelect");
  const toggle = el("btnToggleTaskFilters");
  const wrap = el("taskMaterialTechFiltersWrap");
  const title = el("taskMaterialTechTitle");
  const picked = el("taskMaterialPicked");
  const results = el("taskMaterialSearchResults");
  const select = el("taskMaterialSelect");
  const qty = el("taskMaterialQty");
  const addBtn = el("btnAddTaskMaterial");
  const clearBtn = el("btnClearTaskMaterials");
  const draftList = el("taskMaterialDraftList");
  if(!search || !category || !toggle || !wrap || !results || !select || !qty || !addBtn || !clearBtn || !draftList) return;

  let card = search.closest(".card");
  if(!card || card.dataset.legacy3105 === "1") return;
  card.dataset.legacy3105 = "1";
  card.classList.add("material-legacy");

  const oldH3 = card.querySelector("h3");
  if(oldH3) oldH3.remove();

  const intro = document.createElement("div");
  intro.innerHTML = `
    <div class="legacy-title">Materiais da pendência</div>
    <div class="legacy-toolbar">
      <div class="legacy-search-wrap"></div>
      <div class="legacy-category-wrap"></div>
      <div class="legacy-filter-btn"><button type="button" id="btnToggleTaskFiltersClone" class="secondary">Filtro técnico</button></div>
    </div>
  `;
  card.prepend(intro);

  // move original elements into legacy wrappers
  const searchLabel = search.previousElementSibling;
  const catLabel = category.previousElementSibling;
  const searchWrap = intro.querySelector(".legacy-search-wrap");
  const categoryWrap = intro.querySelector(".legacy-category-wrap");
  if(searchLabel) searchWrap.appendChild(searchLabel);
  searchWrap.appendChild(search);
  if(catLabel) categoryWrap.appendChild(catLabel);
  categoryWrap.appendChild(category);

  // replace original toggle row
  const toggleRow = toggle.closest(".row");
  if(toggleRow) toggleRow.remove();
  toggle.style.display = "none";
  intro.querySelector("#btnToggleTaskFiltersClone").addEventListener("click", ()=>toggle.click());

  wrap.classList.add("legacy-section-muted");

  // create bottom grid and move controls under results like older version
  const selectLabel = select.previousElementSibling;
  const qtyLabel = qty.previousElementSibling;
  const addRow = addBtn.closest(".row");

  const grid = document.createElement("div");
  grid.className = "legacy-grid";
  grid.innerHTML = `
    <div class="legacy-selected-wrap"></div>
    <div class="legacy-qty-wrap"></div>
    <div class="legacy-add-wrap"></div>
  `;
  if(selectLabel) grid.querySelector(".legacy-selected-wrap").appendChild(selectLabel);
  grid.querySelector(".legacy-selected-wrap").appendChild(select);
  if(qtyLabel) grid.querySelector(".legacy-qty-wrap").appendChild(qtyLabel);
  grid.querySelector(".legacy-qty-wrap").appendChild(qty);
  if(addRow){
    addRow.remove();
  }
  const fakeLabel = document.createElement("label");
  fakeLabel.innerHTML = "&nbsp;";
  grid.querySelector(".legacy-add-wrap").appendChild(fakeLabel);
  grid.querySelector(".legacy-add-wrap").appendChild(addBtn);

  draftList.parentNode.insertBefore(grid, draftList);
  clearBtn.classList.add("secondary");

  // make technical filters auto-title/visibility like older version
  function sync3105(){
    const eligible = ["Rolamentos","Parafusos","O-rings","Retentores","Correias"].includes(category.value);
    if(title){
      title.textContent = category.value ? ("Filtros técnicos - " + category.value) : "Filtros técnicos";
    }
    const clone = intro.querySelector("#btnToggleTaskFiltersClone");
    if(clone){
      clone.textContent = "Filtro técnico";
      clone.disabled = !eligible;
      clone.style.opacity = eligible ? "1" : ".7";
    }
    if(!eligible){
      wrap.classList.add("hidden");
    }
    if(picked && (!picked.textContent || picked.textContent.trim() === "")){
      picked.textContent = "⬇️ Toque em um material para selecionar";
    }
  }
  category.addEventListener("change", sync3105);
  sync3105();
}

(function patchMaterialResults3105(){
  const oldRenderResults = typeof m303_renderResults === "function" ? m303_renderResults : null;
  if(oldRenderResults){
    m303_renderResults = function(){
      oldRenderResults();
      const results = el("taskMaterialSearchResults");
      if(!results) return;
      results.querySelectorAll(".item").forEach(node=>node.classList.add("result-item"));
    };
  }

  const oldPick = window.pickTaskMaterial;
  if(typeof oldPick === "function"){
    window.pickTaskMaterial = function(id){
      oldPick(id);
      const sel = el("taskMaterialSelect");
      const picked = el("taskMaterialPicked");
      if(sel && sel.options.length && sel.value){
        const txt = sel.options[0].textContent || "";
        if(picked && txt) picked.textContent = "Selecionado: " + txt;
      }
    };
  }

  const oldEnsure = typeof ensureMaterialEngine3104 === "function" ? ensureMaterialEngine3104 : null;
  if(oldEnsure){
    ensureMaterialEngine3104 = async function(){
      await oldEnsure();
      ensureMaterialLegacyUI3105();
    };
  }

  const oldRenderAll = typeof renderAll === "function" ? renderAll : null;
  if(oldRenderAll){
    renderAll = function(){
      oldRenderAll();
      ensureMaterialLegacyUI3105();
    };
  }

  document.addEventListener("DOMContentLoaded", ()=>{
    setTimeout(ensureMaterialLegacyUI3105, 250);
    setTimeout(ensureMaterialLegacyUI3105, 1000);
  });
})();



// ===== 31.0.6 correção final de busca/categorias =====
function seedMaterials3106(){
  const list = [
    {codigo:"910017539",nome:"PARAFUSO ALLEN M12 X 100 MM",categoria:"Parafusos",unidade:"PC",tipo:"Allen",rosca:"M12",comprimento:"100"},
    {codigo:"910054816",nome:"PARAFUSO SEXTAVADO M8 X 30 MM",categoria:"Parafusos",unidade:"PC",tipo:"Sextavado",rosca:"M8",comprimento:"30"},
    {codigo:"910054801",nome:"PARAFUSO ALLEN M10 X 60 MM",categoria:"Parafusos",unidade:"PC",tipo:"Allen",rosca:"M10",comprimento:"60"},
    {codigo:"910041714",nome:"PORCA M8 SEXTAVADA",categoria:"Porcas",unidade:"PC",rosca:"M8"},
    {codigo:"910016234",nome:"ROLAMENTO 6205 ZZ",categoria:"Rolamentos",unidade:"PC",diametroInterno:"25",diametroExterno:"52",largura:"15"},
    {codigo:"910013247",nome:"RETENTOR 35 X 52 X 7",categoria:"Retentores",unidade:"PC",diametroInterno:"35",diametroExterno:"52",largura:"7"},
    {codigo:"910020025",nome:"O-RING 32 X 3 NBR",categoria:"O-rings",unidade:"PC",diametroInterno:"32",perfil:"3",material:"NBR"},
    {codigo:"910020026",nome:"CORREIA A-45",categoria:"Correias",unidade:"PC",tipo:"A",comprimento:"45",perfil:"A"},
    {codigo:"910020027",nome:"POLIA 2 CANAIS A",categoria:"Polias",unidade:"PC",perfil:"A"},
    {codigo:"910020028",nome:"VALVULA SOLENOIDE 220V",categoria:"Válvulas",unidade:"PC",tensao:"220"},
    {codigo:"910020029",nome:"SENSOR INDUTIVO M12 24V",categoria:"Sensores",unidade:"PC",rosca:"M12",tensao:"24"},
    {codigo:"910020030",nome:"RELE 24V 10A",categoria:"Relés",unidade:"PC",tensao:"24"},
    {codigo:"910020031",nome:"RESISTENCIA TUBULAR 250W 220V",categoria:"Resistências",unidade:"PC",potencia:"250",tensao:"220"}
  ];
  const byCode = new Map();
  (Array.isArray(state.materiais) ? state.materiais : []).forEach(m=>{
    const c = String(m?.codigo || m?.id || "").trim();
    if(c) byCode.set(c, {...m, id:c});
  });
  list.forEach(m=>{
    if(!byCode.has(m.codigo)) byCode.set(m.codigo, {...m, id:m.codigo});
  });
  state.materiais = Array.from(byCode.values());
  try{ localStorage.setItem("prometeon_m303_cache", JSON.stringify(state.materiais)); }catch(e){}
}
function categoriesFromState3106(){
  const counts = {};
  (Array.isArray(state.materiais) ? state.materiais : []).forEach(m=>{
    const cat = String(m?.categoria || m303_inferCategory(String(m?.nome || m?.descricao || m?.codigo || "")) || "Outros").trim() || "Outros";
    counts[cat] = (counts[cat] || 0) + 1;
  });
  return counts;
}
function hardRenderCategories3106(){
  const sel = el("taskMaterialCategorySelect");
  if(!sel) return;
  seedMaterials3106();
  const counts = categoriesFromState3106();
  const ordered = Object.keys(counts).sort((a,b)=>a.localeCompare(b,"pt-BR"));
  const current = sel.value || "";
  sel.innerHTML = `<option value="">Todos (${state.materiais.length})</option>` + ordered.map(cat=>`<option value="${safe(cat)}">${safe(cat)} (${counts[cat]})</option>`).join("");
  if(current && counts[current]) sel.value = current;
}
function hardQuery3106(){
  seedMaterials3106();
  const q = String(el("taskMaterialSearch")?.value || "").trim().toLowerCase();
  const cat = String(el("taskMaterialCategorySelect")?.value || "").trim();
  const filters = typeof m303_filters === "function" ? m303_filters() : {};
  const rows = (Array.isArray(state.materiais) ? state.materiais : []).map(m303_norm).filter(m=>{
    if(cat && m.categoria !== cat) return false;
    for(const [k,v] of Object.entries(filters || {})){
      if(v && !String(m[k] || "").toLowerCase().includes(String(v).toLowerCase())) return false;
    }
    if(!q) return true;
    const hay = [m.codigo,m.nome,m.categoria,m.tipo,m.rosca,m.diametro,m.comprimento,m.material,m.perfil].join(" ").toLowerCase();
    return q.split(/\s+/).every(t=>hay.includes(t));
  });
  return rows.sort((a,b)=>String(a.nome).localeCompare(String(b.nome),"pt-BR")).slice(0,80);
}
function hardRenderResults3106(){
  const box = el("taskMaterialSearchResults");
  if(!box) return;
  const rows = hardQuery3106();
  box.innerHTML = rows.length ? rows.map(m=>`
    <div class="item" data-id="${safe(String(m.id))}" onclick="window.pickTaskMaterial('${safe(String(m.id))}')">
      <strong>${safe(m.codigo)}</strong>
      <div>${safe(m.nome)}</div>
      <div class="helper-text">${safe(m.unidade || "PC")} • ${safe(m.categoria || "Outros")}${m.rosca ? " • " + safe(m.rosca) : ""}${m.comprimento ? " • Comp " + safe(m.comprimento) : ""}</div>
    </div>
  `).join("") : `<div class="helper-text">Nenhum material encontrado.</div>`;
  const debug = el("taskMaterialDebug");
  if(debug){
    const counts = categoriesFromState3106();
    debug.textContent = `base: ${state.materiais.length} • categorias: ${Object.keys(counts).length} • exibidos: ${rows.length}`;
  }
}
function hardRenderTechTitle3106(){
  const title = el("taskMaterialTechTitle");
  const wrap = el("taskMaterialTechFiltersWrap");
  const cat = String(el("taskMaterialCategorySelect")?.value || "");
  if(title) title.textContent = cat ? `Filtros técnicos - ${cat}` : "Filtros técnicos";
  const eligible = ["Parafusos","Rolamentos","O-rings","Retentores","Correias","Resistências"].includes(cat);
  if(!eligible && wrap) wrap.classList.add("hidden");
}
function bindHardMaterial3106(){
  const search = el("taskMaterialSearch");
  const cat = el("taskMaterialCategorySelect");
  const apply = el("btnApplyTaskMaterialFilters");
  const clear = el("btnClearTaskMaterialFilters");
  const toggle = el("btnToggleTaskFilters");
  const clone = document.getElementById("btnToggleTaskFiltersClone");
  if(search && !search.dataset.hard3106){
    search.dataset.hard3106 = "1";
    search.addEventListener("input", hardRenderResults3106);
  }
  if(cat && !cat.dataset.hard3106){
    cat.dataset.hard3106 = "1";
    cat.addEventListener("change", ()=>{
      if(typeof m303_renderTechFilters === "function") m303_renderTechFilters();
      hardRenderCategories3106();
      hardRenderTechTitle3106();
      hardRenderResults3106();
    });
  }
  if(app && !apply.dataset.hard3106){
    apply.dataset.hard3106 = "1";
    apply.addEventListener("click", hardRenderResults3106);
  }
  if(clear && !clear.dataset.hard3106){
    clear.dataset.hard3106 = "1";
    clear.addEventListener("click", ()=>{
      el("taskMaterialTechFilters")?.querySelectorAll("input,select").forEach(n=>n.value="");
      hardRenderResults3106();
    });
  }
  if(toggle && !toggle.dataset.hard3106){
    toggle.dataset.hard3106 = "1";
    toggle.addEventListener("click", hardRenderTechTitle3106);
  }
  if(clone && !clone.dataset.hard3106){
    clone.dataset.hard3106 = "1";
    clone.addEventListener("click", ()=>setTimeout(hardRenderTechTitle3106, 30));
  }
}
(function installHardMaterial3106(){
  const oldEnsure = typeof ensureMaterialEngine3104 === "function" ? ensureMaterialEngine3104 : null;
  if(oldEnsure){
    ensureMaterialEngine3104 = async function(){
      await oldEnsure();
      seedMaterials3106();
      hardRenderCategories3106();
      if(typeof m303_renderTechFilters === "function") m303_renderTechFilters();
      hardRenderTechTitle3106();
      hardRenderResults3106();
      bindHardMaterial3106();
    };
  }
  const oldRenderAll = typeof renderAll === "function" ? renderAll : null;
  if(oldRenderAll){
    renderAll = function(){
      oldRenderAll();
      seedMaterials3106();
      hardRenderCategories3106();
      hardRenderTechTitle3106();
      hardRenderResults3106();
      bindHardMaterial3106();
    };
  }
  document.addEventListener("DOMContentLoaded", ()=>{
    setTimeout(()=>{
      seedMaterials3106();
      hardRenderCategories3106();
      hardRenderTechTitle3106();
      hardRenderResults3106();
      bindHardMaterial3106();
    }, 200);
    setTimeout(()=>{
      seedMaterials3106();
      hardRenderCategories3106();
      hardRenderTechTitle3106();
      hardRenderResults3106();
      bindHardMaterial3106();
    }, 900);
  });
})();



// ===== 31.1.0 MOTOR LIMPO DE MATERIAIS =====
const MATERIALS_SEED_3110 = [{"codigo": "910017539", "nome": "PARAFUSO ALLEN M12 X 100 MM", "categoria": "Parafusos", "unidade": "PC", "tipo": "Allen", "rosca": "M12", "comprimento": "100"}, {"codigo": "910054816", "nome": "PARAFUSO SEXTAVADO M8 X 30 MM", "categoria": "Parafusos", "unidade": "PC", "tipo": "Sextavado", "rosca": "M8", "comprimento": "30"}, {"codigo": "910054801", "nome": "PARAFUSO ALLEN M10 X 60 MM", "categoria": "Parafusos", "unidade": "PC", "tipo": "Allen", "rosca": "M10", "comprimento": "60"}, {"codigo": "910041714", "nome": "PORCA M8 SEXTAVADA", "categoria": "Porcas", "unidade": "PC", "rosca": "M8"}, {"codigo": "910016234", "nome": "ROLAMENTO 6205 ZZ", "categoria": "Rolamentos", "unidade": "PC", "diametroInterno": "25", "diametroExterno": "52", "largura": "15"}, {"codigo": "910013247", "nome": "RETENTOR 35 X 52 X 7", "categoria": "Retentores", "unidade": "PC", "diametroInterno": "35", "diametroExterno": "52", "largura": "7"}, {"codigo": "910020025", "nome": "O-RING 32 X 3 NBR", "categoria": "O-rings", "unidade": "PC", "diametroInterno": "32", "perfil": "3", "material": "NBR"}, {"codigo": "910020026", "nome": "CORREIA A-45", "categoria": "Correias", "unidade": "PC", "tipo": "A", "comprimento": "45", "perfil": "A"}, {"codigo": "910020027", "nome": "POLIA 2 CANAIS A", "categoria": "Polias", "unidade": "PC", "perfil": "A"}, {"codigo": "910020028", "nome": "VALVULA SOLENOIDE 220V", "categoria": "Válvulas", "unidade": "PC", "tensao": "220"}, {"codigo": "910020029", "nome": "SENSOR INDUTIVO M12 24V", "categoria": "Sensores", "unidade": "PC", "rosca": "M12", "tensao": "24"}, {"codigo": "910020030", "nome": "RELE 24V 10A", "categoria": "Relés", "unidade": "PC", "tensao": "24"}, {"codigo": "910020031", "nome": "RESISTENCIA TUBULAR 250W 220V", "categoria": "Resistências", "unidade": "PC", "potencia": "250", "tensao": "220"}];

function m3110Code(m){
  return String(m?.codigo || m?.code || m?.cod || m?.materialCodigo || m?.id || "-").trim();
}
function m3110Name(m){
  return String(m?.nome || m?.descricao || m?.description || m?.desc || m?.materialNome || "Sem descrição").trim();
}
function m3110Unit(m){
  return String(m?.unidade || m?.unit || "PC").trim();
}
function m3110InferCategory(text){
  const t = String(text || "").toLowerCase();
  if(t.includes("rol")) return "Rolamentos";
  if(t.includes("paraf")) return "Parafusos";
  if(t.includes("porca")) return "Porcas";
  if(t.includes("o-ring") || t.includes("oring")) return "O-rings";
  if(t.includes("retentor")) return "Retentores";
  if(t.includes("correia")) return "Correias";
  if(t.includes("polia")) return "Polias";
  if(t.includes("válvula") || t.includes("valvula")) return "Válvulas";
  if(t.includes("sensor")) return "Sensores";
  if(t.includes("relé") || t.includes("rele")) return "Relés";
  if(t.includes("resist")) return "Resistências";
  return "Outros";
}
function m3110Parse(name){
  const u = String(name || "").toUpperCase();
  let tipo = "";
  if(/ALLEN/.test(u)) tipo = "Allen";
  else if(/SEXTAV/.test(u)) tipo = "Sextavado";
  else if(/PHILIPS/.test(u)) tipo = "Philips";
  else if(/FENDA/.test(u)) tipo = "Fenda";

  const roscaMatch = u.match(/\b(M\d+(?:[Xx]\d+(?:[.,]\d+)?)?)\b|\b(NC ?\d+\/\d+)\b|\b(W ?\d+\/\d+)\b/);
  const compMatch = u.match(/\bX\s*(\d{1,4}(?:[.,]\d+)?)\s*MM\b|\bCOMP(?:RIMENTO)?\s*(\d{1,4}(?:[.,]\d+)?)\b/);
  const wattMatch = u.match(/\b(\d{1,5})\s*W\b/);
  const voltMatch = u.match(/\b(\d{2,4})\s*V\b/);

  return {
    tipo,
    rosca: roscaMatch ? (roscaMatch[1] || roscaMatch[2] || roscaMatch[3] || "") : "",
    comprimento: compMatch ? (compMatch[1] || compMatch[2] || "") : "",
    potencia: wattMatch ? wattMatch[1] : "",
    tensao: voltMatch ? voltMatch[1] : ""
  };
}
function m3110NormalizeOne(m){
  const p = m3110Parse(m3110Name(m));
  return {
    ...m,
    id: String(m?.id || m3110Code(m)),
    codigo: m3110Code(m),
    nome: m3110Name(m),
    unidade: m3110Unit(m),
    categoria: String(m?.categoria || m?.category || m?.grupo || "").trim() || m3110InferCategory(`${m3110Code(m)} ${m3110Name(m)}`),
    tipo: String(m?.tipo || m?.subtipo || m?.cabeca || "").trim() || p.tipo,
    rosca: String(m?.rosca || m?.thread || m?.bitola || "").trim() || p.rosca,
    diametro: String(m?.diametro || "").trim(),
    comprimento: String(m?.comprimento || m?.length || m?.comp || "").trim() || p.comprimento,
    diametroInterno: String(m?.diametroInterno || m?.diInterno || "").trim(),
    diametroExterno: String(m?.diametroExterno || m?.deExterno || "").trim(),
    largura: String(m?.largura || "").trim(),
    perfil: String(m?.perfil || "").trim(),
    material: String(m?.material || "").trim(),
    potencia: String(m?.potencia || "").trim() || p.potencia,
    tensao: String(m?.tensao || m?.voltagem || "").trim() || p.tensao
  };
}
function m3110SeedMerged(rows){
  const map = new Map();
  MATERIALS_SEED_3110.forEach(m => map.set(String(m.codigo), m3110NormalizeOne({...m, id:m.codigo})));
  (rows || []).forEach(m => {
    const n = m3110NormalizeOne(m);
    const c = String(n.codigo || n.id || "").trim();
    if(c) map.set(c, n);
  });
  return Array.from(map.values());
}
function m3110SaveCache(rows){
  try {
    localStorage.setItem("prometeon_m3110_cache", JSON.stringify(rows || []));
  } catch(e) {}
}
function m3110LoadCache(){
  try {
    const rows = JSON.parse(localStorage.getItem("prometeon_m3110_cache") || "[]");
    return Array.isArray(rows) ? rows : [];
  } catch(e) {
    return [];
  }
}
async function m3110LoadMaterialsSafe(){
  let firestoreRows = [];
  try {
    if(db && db.collection && auth && auth.currentUser){
      const snap = await db.collection("materiais").get();
      firestoreRows = snap.docs.map(d => ({id:d.id, ...d.data()}));
    }
  } catch(e) {}
  const cacheRows = m3110LoadCache();
  const chosen = firestoreRows.length ? firestoreRows : cacheRows;
  const merged = m3110SeedMerged(chosen);
  state.materiais = merged;
  state._materials3110 = merged;
  m3110SaveCache(merged);
  return merged;
}
function m3110CategoryCounts(){
  const counts = {};
  (state._materials3110 || []).forEach(m => {
    const cat = String(m.categoria || "Outros");
    counts[cat] = (counts[cat] || 0) + 1;
  });
  return counts;
}
function m3110FilterConfig(cat){
  if(cat === "Parafusos") return [
    {key:"tipo", label:"Tipo", kind:"select"},
    {key:"rosca", label:"Rosca", kind:"text", placeholder:"M8, NC 3/8, W 1/2"},
    {key:"diametro", label:"Diâmetro", kind:"text"},
    {key:"comprimento", label:"Comprimento", kind:"text"}
  ];
  if(cat === "Rolamentos") return [
    {key:"diametroInterno", label:"Diâmetro interno", kind:"text"},
    {key:"diametroExterno", label:"Diâmetro externo", kind:"text"},
    {key:"largura", label:"Largura", kind:"text"}
  ];
  if(cat === "O-rings" || cat === "Retentores") return [
    {key:"diametroInterno", label:"Diâmetro interno", kind:"text"},
    {key:"diametroExterno", label:"Diâmetro externo", kind:"text"},
    {key:"perfil", label:"Perfil", kind:"text"},
    {key:"material", label:"Material", kind:"text"}
  ];
  if(cat === "Correias") return [
    {key:"tipo", label:"Tipo", kind:"text"},
    {key:"comprimento", label:"Comprimento", kind:"text"},
    {key:"perfil", label:"Perfil", kind:"text"}
  ];
  if(cat === "Resistências") return [
    {key:"potencia", label:"Potência (W)", kind:"text"},
    {key:"tensao", label:"Tensão (V)", kind:"text"}
  ];
  return [];
}
function m3110RenderCategories(){
  const sel = el("taskMaterialCategorySelect");
  if(!sel) return;
  const counts = m3110CategoryCounts();
  const ordered = Object.keys(counts).sort((a,b)=>a.localeCompare(b,"pt-BR"));
  const current = sel.value || "";
  sel.innerHTML = `<option value="">Todos (${(state._materials3110 || []).length})</option>` +
    ordered.map(cat => `<option value="${safe(cat)}">${safe(cat)} (${counts[cat]})</option>`).join("");
  if(current && counts[current]) sel.value = current;
}
function m3110RenderTechFilters(){
  const wrap = el("taskMaterialTechFilters");
  const title = el("taskMaterialTechTitle");
  const outer = el("taskMaterialTechFiltersWrap");
  const cat = String(el("taskMaterialCategorySelect")?.value || "");
  if(!wrap || !outer) return;
  if(title) title.textContent = cat ? `Filtros técnicos - ${cat}` : "Filtros técnicos";
  const conf = m3110FilterConfig(cat);
  if(!conf.length){
    wrap.innerHTML = `<div class="helper-text">Nenhum filtro técnico específico para esta categoria.</div>`;
    outer.classList.add("hidden");
    return;
  }
  outer.classList.remove("hidden");
  const rows = (state._materials3110 || []).filter(m => !cat || m.categoria === cat);
  wrap.innerHTML = conf.map(f => {
    if(f.kind === "select"){
      const opts = [...new Set(rows.map(r => String(r[f.key] || "").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
      return `<label>${safe(f.label)}</label><select id="m3110_${safe(f.key)}"><option value="">Todos</option>${opts.map(v=>`<option value="${safe(v)}">${safe(v)}</option>`).join("")}</select>`;
    }
    return `<label>${safe(f.label)}</label><input id="m3110_${safe(f.key)}" type="text" placeholder="${safe(f.placeholder || "")}" />`;
  }).join("");
}
function m3110CurrentFilters(){
  const cat = String(el("taskMaterialCategorySelect")?.value || "");
  const conf = m3110FilterConfig(cat);
  const obj = {};
  conf.forEach(f => obj[f.key] = String(el(`m3110_${f.key}`)?.value || "").trim().toLowerCase());
  return obj;
}
function m3110Meta(m){
  const parts = [m.unidade || "PC", m.categoria || "Outros"];
  if(m.tipo) parts.push(m.tipo);
  if(m.rosca) parts.push(m.rosca);
  if(m.diametroInterno) parts.push(`DI ${m.diametroInterno}`);
  if(m.diametroExterno) parts.push(`DE ${m.diametroExterno}`);
  if(m.diametro && !m.diametroExterno) parts.push(`Ø ${m.diametro}`);
  if(m.largura) parts.push(`Larg ${m.largura}`);
  if(m.comprimento) parts.push(`Comp ${m.comprimento}`);
  if(m.perfil) parts.push(m.perfil);
  if(m.material) parts.push(m.material);
  if(m.potencia) parts.push(`${m.potencia}W`);
  if(m.tensao) parts.push(`${m.tensao}V`);
  return parts.join(" • ");
}
function m3110Query(){
  const rows = (state._materials3110 || []).slice();
  const q = String(el("taskMaterialSearch")?.value || "").trim().toLowerCase();
  const cat = String(el("taskMaterialCategorySelect")?.value || "");
  const filters = m3110CurrentFilters();
  let out = rows;
  if(cat) out = out.filter(r => r.categoria === cat);
  Object.entries(filters).forEach(([k,v]) => {
    if(!v) return;
    out = out.filter(r => String(r[k] || "").toLowerCase().includes(v));
  });
  if(!q) return out.slice(0, 80);
  const tokens = q.split(/\s+/).filter(Boolean);
  return out.map(r => {
    const hay = [r.codigo,r.nome,r.categoria,r.tipo,r.rosca,r.diametro,r.comprimento,r.material,r.perfil].join(" ").toLowerCase();
    let score = 0;
    if(String(r.codigo).toLowerCase() === q) score += 50;
    if(String(r.codigo).toLowerCase().includes(q)) score += 20;
    if(String(r.nome).toLowerCase().startsWith(q)) score += 15;
    if(String(r.nome).toLowerCase().includes(q)) score += 12;
    if(String(r.categoria).toLowerCase().includes(q)) score += 5;
    tokens.forEach(t => { if(hay.includes(t)) score += 3; });
    return {...r, _score: score};
  }).filter(r => r._score > 0)
    .sort((a,b)=> b._score - a._score || String(a.nome).localeCompare(String(b.nome),"pt-BR"))
    .slice(0, 80);
}
function m3110RenderResults(){
  const box = el("taskMaterialSearchResults");
  const debug = el("taskMaterialDebug");
  if(!box) return;
  const rows = m3110Query();
  box.innerHTML = rows.length ? rows.map(m => `
    <div class="item" data-id="${safe(String(m.id))}" onclick="window.pickTaskMaterial3110('${safe(String(m.id))}')">
      <strong>${safe(m.codigo)}</strong>
      <div>${safe(m.nome)}</div>
      <div class="helper-text">${safe(m3110Meta(m))}</div>
    </div>
  `).join("") : `<div class="helper-text">Nenhum material encontrado.</div>`;
  if(debug){
    const counts = m3110CategoryCounts();
    debug.textContent = `base: ${(state._materials3110 || []).length} • categorias: ${Object.keys(counts).length} • exibidos: ${rows.length}`;
  }
}
window.pickTaskMaterial3110 = function(id){
  const m = (state._materials3110 || []).find(r => String(r.id) === String(id));
  if(!m) return;
  document.querySelectorAll("#taskMaterialSearchResults .item").forEach(n => n.classList.remove("selected"));
  document.querySelector(`#taskMaterialSearchResults .item[data-id="${CSS.escape(String(id))}"]`)?.classList.add("selected");
  const sel = el("taskMaterialSelect");
  const picked = el("taskMaterialPicked");
  if(sel) sel.innerHTML = `<option value="${safe(String(m.id))}">${safe(m.codigo)} • ${safe(m.nome)}</option>`;
  if(picked) picked.textContent = `Selecionado: ${m.codigo} • ${m.nome}`;
}
function m3110AddSelected(){
  const id = String(el("taskMaterialSelect")?.value || "");
  if(!id) return;
  const m = (state._materials3110 || []).find(r => String(r.id) === id);
  if(!m) return;
  const qty = Math.max(1, Number(el("taskMaterialQty")?.value || 1));
  const exists = (state.selectedMaterials || []).some(x => String(x.codigo || "") === String(m.codigo));
  if(exists) return;
  state.selectedMaterials.push({
    codigo: m.codigo,
    descricao: m.nome,
    nome: m.nome,
    categoria: m.categoria,
    quantidade: qty
  });
  renderSelectedMaterials();
}
function m3110ClearSelected(){
  state.selectedMaterials = [];
  renderSelectedMaterials();
  const picked = el("taskMaterialPicked");
  if(picked) picked.textContent = "⬇️ Toque em um material para selecionar";
  const sel = el("taskMaterialSelect");
  if(sel) sel.innerHTML = `<option value="">Nenhum material selecionado</option>`;
}
function m3110Bind(){
  const search = el("taskMaterialSearch");
  const cat = el("taskMaterialCategorySelect");
  const add = el("btnAddTaskMaterial");
  const clearMat = el("btnClearTaskMaterials");
  const apply = el("btnApplyTaskMaterialFilters");
  const clearFilters = el("btnClearTaskMaterialFilters");
  const toggle = el("btnToggleTaskFilters");
  const clone = document.getElementById("btnToggleTaskFiltersClone");

  if(search && !search.dataset.m3110){
    search.dataset.m3110 = "1";
    search.addEventListener("input", m3110RenderResults);
  }
  if(cat && !cat.dataset.m3110){
    cat.dataset.m3110 = "1";
    cat.addEventListener("change", ()=>{
      m3110RenderCategories();
      m3110RenderTechFilters();
      m3110RenderResults();
    });
  }
  if(add && !add.dataset.m3110){
    add.dataset.m3110 = "1";
    add.addEventListener("click", m3110AddSelected);
  }
  if(clearMat && !clearMat.dataset.m3110){
    clearMat.dataset.m3110 = "1";
    clearMat.addEventListener("click", m3110ClearSelected);
  }
  if(apply && !apply.dataset.m3110){
    apply.dataset.m3110 = "1";
    apply.addEventListener("click", m3110RenderResults);
  }
  if(clearFilters && !clearFilters.dataset.m3110){
    clearFilters.dataset.m3110 = "1";
    clearFilters.addEventListener("click", ()=>{
      el("taskMaterialTechFilters")?.querySelectorAll("input,select").forEach(n=>n.value="");
      m3110RenderResults();
    });
  }
  if(toggle && !toggle.dataset.m3110){
    toggle.dataset.m3110 = "1";
    toggle.addEventListener("click", ()=> setTimeout(m3110RenderTechFilters, 20));
  }
  if(clone && !clone.dataset.m3110){
    clone.dataset.m3110 = "1";
    clone.addEventListener("click", ()=> setTimeout(m3110RenderTechFilters, 20));
  }
  el("taskMaterialTechFilters")?.addEventListener("input", m3110RenderResults);
  el("taskMaterialTechFilters")?.addEventListener("change", m3110RenderResults);
}
async function ensureMaterialEngine3110(){
  await m3110LoadMaterialsSafe();
  m3110RenderCategories();
  m3110RenderTechFilters();
  m3110RenderResults();
  m3110Bind();
  if(typeof ensureMaterialLegacyUI3105 === "function") ensureMaterialLegacyUI3105();
}
(function install3110(){
  const oldRenderAll = typeof renderAll === "function" ? renderAll : null;
  if(oldRenderAll){
    renderAll = function(){
      oldRenderAll();
      ensureMaterialEngine3110();
    };
  }
  const oldSetView = typeof setView === "function" ? setView : null;
  if(oldSetView){
    setView = function(view){
      oldSetView(view);
      if(view === "pendencias"){
        setTimeout(ensureMaterialEngine3110, 0);
        setTimeout(ensureMaterialEngine3110, 300);
      }
    };
  }
  document.addEventListener("DOMContentLoaded", ()=>{
    setTimeout(ensureMaterialEngine3110, 150);
    setTimeout(ensureMaterialEngine3110, 800);
  });
})();


// ===== 31.1.1 INIT TRAVADO SEM CONFLITO =====
(function install3111HardInit(){
  window.__PROMETEON_3111 = true;

  function p3111Log(msg){
    try{
      const dbg = el("taskMaterialDebug");
      if(dbg) dbg.textContent = msg;
    }catch(e){}
  }

  function p3111EnsureBase(){
    if(!Array.isArray(state.materiais)) state.materiais = [];
    if(!Array.isArray(state.selectedMaterials)) state.selectedMaterials = [];
    if(typeof MATERIALS_SEED_3110 !== "undefined"){
      const map = new Map();
      MATERIALS_SEED_3110.forEach(m => map.set(String(m.codigo), m3110NormalizeOne({...m, id:m.codigo})));
      state.materiais.forEach(m => {
        const n = m3110NormalizeOne(m);
        const c = String(n.codigo || n.id || "").trim();
        if(c) map.set(c, n);
      });
      state._materials3110 = Array.from(map.values());
      state.materiais = state._materials3110.slice();
      try{ localStorage.setItem("prometeon_m3110_cache", JSON.stringify(state._materials3110)); }catch(e){}
    }
  }

  async function p3111LoadAndRender(){
    try{
      if(typeof m3110LoadMaterialsSafe === "function"){
        await m3110LoadMaterialsSafe();
      }
    }catch(e){}
    p3111EnsureBase();

    const search = el("taskMaterialSearch");
    const category = el("taskMaterialCategorySelect");
    const results = el("taskMaterialSearchResults");
    const techWrap = el("taskMaterialTechFiltersWrap");
    if(!search || !category || !results) return;

    if(typeof m3110RenderCategories === "function") m3110RenderCategories();
    if(typeof m3110RenderTechFilters === "function") m3110RenderTechFilters();
    if(typeof m3110RenderResults === "function") m3110RenderResults();
    if(typeof m3110Bind === "function") m3110Bind();
    if(typeof ensureMaterialLegacyUI3105 === "function") ensureMaterialLegacyUI3105();

    const optionCount = category.options ? category.options.length : 0;
    const itemCount = results.querySelectorAll(".item").length;
    if(optionCount <= 1){
      p3111EnsureBase();
      try{ m3110RenderCategories(); }catch(e){}
    }
    if((results.querySelectorAll(".item").length === 0) && String(search.value || "").trim()){
      try{ m3110RenderResults(); }catch(e){}
    }

    const cat = String(category.value || "");
    if(["Parafusos","Rolamentos","O-rings","Retentores","Correias","Resistências"].includes(cat)){
      techWrap?.classList.remove("hidden");
    }

    const counts = (category.options && category.options.length) || 0;
    const shown = results.querySelectorAll(".item").length;
    p3111Log(`31.1.1 ativo • categorias: ${counts} • resultados: ${shown} • base: ${(state._materials3110 || []).length}`);
  }

  function p3111BindHard(){
    const search = el("taskMaterialSearch");
    const category = el("taskMaterialCategorySelect");
    const tech = el("taskMaterialTechFilters");
    const add = el("btnAddTaskMaterial");
    const clear = el("btnClearTaskMaterials");
    if(search && !search.dataset.p3111){
      search.dataset.p3111 = "1";
      search.addEventListener("input", ()=>setTimeout(p3111LoadAndRender, 10));
    }
    if(category && !category.dataset.p3111){
      category.dataset.p3111 = "1";
      category.addEventListener("change", ()=>setTimeout(p3111LoadAndRender, 10));
    }
    if(tech && !tech.dataset.p3111){
      tech.dataset.p3111 = "1";
      tech.addEventListener("input", ()=>setTimeout(()=>{
        try{ m3110RenderResults(); }catch(e){}
      }, 10));
      tech.addEventListener("change", ()=>setTimeout(()=>{
        try{ m3110RenderResults(); }catch(e){}
      }, 10));
    }
    if(add && !add.dataset.p3111){
      add.dataset.p3111 = "1";
      add.addEventListener("click", ()=>{
        try{ m3110AddSelected(); }catch(e){}
      });
    }
    if(clear && !clear.dataset.p3111){
      clear.dataset.p3111 = "1";
      clear.addEventListener("click", ()=>{
        try{ m3110ClearSelected(); }catch(e){}
      });
    }
  }

  window.ensureMaterialEngine3111 = async function(){
    await p3111LoadAndRender();
    p3111BindHard();
  };

  document.addEventListener("DOMContentLoaded", ()=>{
    setTimeout(window.ensureMaterialEngine3111, 150);
    setTimeout(window.ensureMaterialEngine3111, 700);
    setTimeout(window.ensureMaterialEngine3111, 1600);
  });

  const oldSetView3111 = (typeof setView === "function") ? setView : null;
  if(oldSetView3111 && !window.__PROM_3111_PATCHED_VIEW){
    window.__PROM_3111_PATCHED_VIEW = true;
    setView = function(view){
      oldSetView3111(view);
      if(view === "pendencias"){
        setTimeout(window.ensureMaterialEngine3111, 0);
        setTimeout(window.ensureMaterialEngine3111, 400);
        setTimeout(window.ensureMaterialEngine3111, 1200);
      }
    };
  }

  const oldRenderAll3111 = (typeof renderAll === "function") ? renderAll : null;
  if(oldRenderAll3111 && !window.__PROM_3111_PATCHED_RENDER){
    window.__PROM_3111_PATCHED_RENDER = true;
    renderAll = function(){
      oldRenderAll3111();
      setTimeout(window.ensureMaterialEngine3111, 0);
    };
  }
})();



// ===== 32.0.0 REGRAS FIXAS DE PAINEL =====
function canGestorManageEverything3200(){
  return isGestor();
}
function canMaintOpenPendencia3200(){
  return isManutentor() || isGestor();
}
function canMaintSeeOwnDay3200(){
  return isManutentor() || isGestor();
}
function canMaintUpdateOwnTask3200(task){
  if (isGestor()) return true;
  if (!isManutentor()) return false;
  return String(task?.manutentorId || "") === String(auth?.currentUser?.uid || "");
}
function filterTasksForCurrentRole3200(tasks){
  if (isGestor()) return tasks.slice();
  if (isManutentor()) {
    const uid = String(auth?.currentUser?.uid || "");
    return tasks.filter(t => String(t.manutentorId || "") === uid);
  }
  return [];
}
function filterPendenciasForCurrentRole3200(pends){
  if (isGestor()) return pends.slice();
  if (isManutentor()) {
    const setor = scopeSetorId();
    return pends.filter(p => !setor || String(p.setorId || "") === String(setor));
  }
  return [];
}
function enforceFixedRoleUI3200(){
  const title = el("viewTitle");
  const oldBadge = document.querySelector(".scope-badge");
  if (oldBadge) oldBadge.remove();

  const badge = document.createElement("span");
  badge.className = "scope-badge" + (isManutentor() ? " manutentor" : "");
  badge.textContent = isGestor()
    ? "Gestor • acesso total"
    : isManutentor()
      ? "Manutentor • acesso limitado"
      : "Sem perfil";
  if (title && title.parentElement) title.parentElement.appendChild(badge);

  // lock navigation for maintainer
  if (isManutentor()) {
    ["dashboard","estrutura","usuarios","materiais","historico"].forEach(v => {
      document.querySelectorAll(`.nav-btn[data-view="${v}"]`).forEach(n => n.classList.add("role-locked"));
    });
    if (!["pendencias","programacao"].includes(state.currentView || "")) {
      try { setView("pendencias"); } catch(e) {}
    }
  } else {
    document.querySelectorAll(".nav-btn.role-locked").forEach(n => n.classList.remove("role-locked"));
  }

  // hard-lock admin buttons for manutentor
  const idsToLock = [
    "btnPublishDay","btnSendDayWA","btnOpenAtividade","btnProgramWeek","btnLoadWeek",
    "btnSimularAtividade","btnSalvarAtividade","btnPreviewMaterialCsv","btnImportMaterialCsv",
    "btnDownloadMaterialCsvModel","btnMigrarMaterials","btnExportJson"
  ];
  idsToLock.forEach(id => {
    const node = el(id);
    if (node) node.classList.toggle("role-locked", isManutentor());
  });

  // lock view cards by text hints
  document.querySelectorAll(".card").forEach(card => {
    const t = (card.textContent || "").toLowerCase();
    const adminHints = [
      "cadastro de materiais","importação csv","importacao csv","usuários","usuarios",
      "gerar programação semanal","publicar dia","whatsapp dia","inserir atividade","estrutura"
    ];
    if (isManutentor() && adminHints.some(h => t.includes(h))) {
      card.classList.add("role-locked");
    }
  });
}

(function installFixedRoleRules3200(){
  const oldLoadProfile = typeof loadProfile === "function" ? loadProfile : null;
  if (oldLoadProfile && !window.__PROM_3200_PROFILE) {
    window.__PROM_3200_PROFILE = true;
    loadProfile = async function(){
      await oldLoadProfile();
      setTimeout(enforceFixedRoleUI3200, 30);
    };
  }

  const oldRenderTasks3200 = typeof renderTasks === "function" ? renderTasks : null;
  if (oldRenderTasks3200 && !window.__PROM_3200_TASKS) {
    window.__PROM_3200_TASKS = true;
    renderTasks = function(){
      const backup = Array.isArray(state.tasks) ? state.tasks.slice() : [];
      state.tasks = filterTasksForCurrentRole3200(backup);
      const r = oldRenderTasks3200.apply(this, arguments);
      state.tasks = backup;
      setTimeout(enforceFixedRoleUI3200, 20);
      return r;
    };
  }

  const oldRenderPend3200 = typeof renderPendencias === "function" ? renderPendencias : null;
  if (oldRenderPend3200 && !window.__PROM_3200_PEND) {
    window.__PROM_3200_PEND = true;
    renderPendencias = function(){
      const backup = Array.isArray(state.pendencias) ? state.pendencias.slice() : [];
      state.pendencias = filterPendenciasForCurrentRole3200(backup);
      const r = oldRenderPend3200.apply(this, arguments);
      state.pendencias = backup;
      setTimeout(enforceFixedRoleUI3200, 20);
      return r;
    };
  }

  const oldSetView3200 = typeof setView === "function" ? setView : null;
  if (oldSetView3200 && !window.__PROM_3200_VIEW) {
    window.__PROM_3200_VIEW = true;
    setView = function(view){
      if (isManutentor() && !["pendencias","programacao"].includes(view)) {
        view = "pendencias";
      }
      const r = oldSetView3200.call(this, view);
      setTimeout(enforceFixedRoleUI3200, 20);
      return r;
    };
  }

  const oldRenderAll3200 = typeof renderAll === "function" ? renderAll : null;
  if (oldRenderAll3200 && !window.__PROM_3200_RENDERALL) {
    window.__PROM_3200_RENDERALL = true;
    renderAll = function(){
      const r = oldRenderAll3200.apply(this, arguments);
      setTimeout(enforceFixedRoleUI3200, 20);
      return r;
    };
  }

  document.addEventListener("DOMContentLoaded", () => {
    setTimeout(enforceFixedRoleUI3200, 500);
    setTimeout(enforceFixedRoleUI3200, 1400);
  });
})();


// ===== DEBUG VISUAL 32.0.1 =====
function renderDebugBox(){
  let box = document.getElementById("debugBox");
  if(!box){
    box = document.createElement("div");
    box.id = "debugBox";
    document.body.appendChild(box);
  }

  const materiais = (state.materiais || []).length;
  const cats = document.getElementById("taskMaterialCategorySelect")?.options?.length || 0;
  const itens = document.querySelectorAll("#taskMaterialSearchResults .item").length;

  box.innerHTML = `
  materiais: ${materiais}<br>
  categorias: ${cats}<br>
  resultados: ${itens}
  `;
}

setInterval(renderDebugBox,1000);



// ===== 32.0.2 MATERIAIS CORRIGIDO DEFINITIVO =====
const MATERIALS_FIXED_3202 = [{"codigo": "910017539", "nome": "PARAFUSO ALLEN M12 X 100 MM", "categoria": "Parafusos", "unidade": "PC", "tipo": "Allen", "rosca": "M12", "comprimento": "100"}, {"codigo": "910054816", "nome": "PARAFUSO SEXTAVADO M8 X 30 MM", "categoria": "Parafusos", "unidade": "PC", "tipo": "Sextavado", "rosca": "M8", "comprimento": "30"}, {"codigo": "910054801", "nome": "PARAFUSO ALLEN M10 X 60 MM", "categoria": "Parafusos", "unidade": "PC", "tipo": "Allen", "rosca": "M10", "comprimento": "60"}, {"codigo": "910016237", "nome": "PARAFUSO 03.070.000.000 MIRUMA", "categoria": "Parafusos", "unidade": "PC"}, {"codigo": "935008553", "nome": "PARAFUSO AJUSTE DO LEQUE P/PISTOLA MSD", "categoria": "Parafusos", "unidade": "PC"}, {"codigo": "935008551", "nome": "MOLA P/PARAFUSO DO LEQUE P/PISTOLA MSD", "categoria": "Parafusos", "unidade": "PC"}, {"codigo": "910054830", "nome": "PARAFUSO ALLEN C/CAB M4 X 65", "categoria": "Parafusos", "unidade": "PC", "tipo": "Allen", "rosca": "M4", "comprimento": "65"}, {"codigo": "910054831", "nome": "PARAFUSO ALLEN M6 X 20 MM", "categoria": "Parafusos", "unidade": "PC", "tipo": "Allen", "rosca": "M6", "comprimento": "20"}, {"codigo": "910054832", "nome": "PARAFUSO ALLEN M6 X 30 MM", "categoria": "Parafusos", "unidade": "PC", "tipo": "Allen", "rosca": "M6", "comprimento": "30"}, {"codigo": "910054833", "nome": "PARAFUSO SEXTAVADO M10 X 50 MM", "categoria": "Parafusos", "unidade": "PC", "tipo": "Sextavado", "rosca": "M10", "comprimento": "50"}, {"codigo": "910041714", "nome": "PORCA M8 SEXTAVADA", "categoria": "Porcas", "unidade": "PC", "rosca": "M8"}, {"codigo": "910041715", "nome": "PORCA M10 SEXTAVADA", "categoria": "Porcas", "unidade": "PC", "rosca": "M10"}, {"codigo": "910041716", "nome": "PORCA M12 SEXTAVADA", "categoria": "Porcas", "unidade": "PC", "rosca": "M12"}, {"codigo": "910016234", "nome": "ROLAMENTO 6205 ZZ", "categoria": "Rolamentos", "unidade": "PC", "diametroInterno": "25", "diametroExterno": "52", "largura": "15"}, {"codigo": "910016235", "nome": "ROLAMENTO 6204 ZZ", "categoria": "Rolamentos", "unidade": "PC", "diametroInterno": "20", "diametroExterno": "47", "largura": "14"}, {"codigo": "910016236", "nome": "ROLAMENTO 6308 ZZ", "categoria": "Rolamentos", "unidade": "PC", "diametroInterno": "40", "diametroExterno": "90", "largura": "23"}, {"codigo": "910013247", "nome": "RETENTOR 35 X 52 X 7", "categoria": "Retentores", "unidade": "PC", "diametroInterno": "35", "diametroExterno": "52", "largura": "7"}, {"codigo": "910013248", "nome": "RETENTOR 25 X 47 X 7", "categoria": "Retentores", "unidade": "PC", "diametroInterno": "25", "diametroExterno": "47", "largura": "7"}, {"codigo": "910020025", "nome": "O-RING 32 X 3 NBR", "categoria": "O-rings", "unidade": "PC", "diametroInterno": "32", "perfil": "3", "material": "NBR"}, {"codigo": "910020024", "nome": "O-RING 20 X 2 NBR", "categoria": "O-rings", "unidade": "PC", "diametroInterno": "20", "perfil": "2", "material": "NBR"}, {"codigo": "910020026", "nome": "CORREIA A-45", "categoria": "Correias", "unidade": "PC", "tipo": "A", "comprimento": "45", "perfil": "A"}, {"codigo": "910020040", "nome": "CORREIA B-62", "categoria": "Correias", "unidade": "PC", "tipo": "B", "comprimento": "62", "perfil": "B"}, {"codigo": "910020027", "nome": "POLIA 2 CANAIS A", "categoria": "Polias", "unidade": "PC", "perfil": "A"}, {"codigo": "910020041", "nome": "POLIA 3 CANAIS B", "categoria": "Polias", "unidade": "PC", "perfil": "B"}, {"codigo": "910020028", "nome": "VALVULA SOLENOIDE 220V", "categoria": "Válvulas", "unidade": "PC", "tensao": "220"}, {"codigo": "910020042", "nome": "VALVULA PNEUMATICA 24V", "categoria": "Válvulas", "unidade": "PC", "tensao": "24"}, {"codigo": "910020029", "nome": "SENSOR INDUTIVO M12 24V", "categoria": "Sensores", "unidade": "PC", "rosca": "M12", "tensao": "24"}, {"codigo": "910020043", "nome": "SENSOR FOTOELETRICO 24V", "categoria": "Sensores", "unidade": "PC", "tensao": "24"}, {"codigo": "910020030", "nome": "RELE 24V 10A", "categoria": "Relés", "unidade": "PC", "tensao": "24"}, {"codigo": "910020044", "nome": "RELE 220V 10A", "categoria": "Relés", "unidade": "PC", "tensao": "220"}, {"codigo": "910020031", "nome": "RESISTENCIA TUBULAR 250W 220V", "categoria": "Resistências", "unidade": "PC", "potencia": "250", "tensao": "220"}, {"codigo": "910020045", "nome": "RESISTENCIA CARTUCHO 500W 220V", "categoria": "Resistências", "unidade": "PC", "potencia": "500", "tensao": "220"}, {"codigo": "910099001", "nome": "ARRUELA LISA M8", "categoria": "Outros", "unidade": "PC"}, {"codigo": "910099002", "nome": "ARRUELA PRESSAO M10", "categoria": "Outros", "unidade": "PC"}, {"codigo": "910099003", "nome": "BUCHA DE BRONZE 20 X 25 X 30", "categoria": "Outros", "unidade": "PC"}];

function p3202Safe(v) {
  return String(v == null ? "" : v)
    .replace(/&/g,"&amp;")
    .replace(/</g,"&lt;")
    .replace(/>/g,"&gt;")
    .replace(/"/g,"&quot;");
}

function p3202Norm(m) {
  return {
    ...m,
    id: String(m.id || m.codigo || "").trim(),
    codigo: String(m.codigo || m.id || "").trim(),
    nome: String(m.nome || m.descricao || "").trim(),
    categoria: String(m.categoria || "Outros").trim() || "Outros",
    unidade: String(m.unidade || "PC").trim() || "PC",
    tipo: String(m.tipo || "").trim(),
    rosca: String(m.rosca || "").trim(),
    diametro: String(m.diametro || "").trim(),
    comprimento: String(m.comprimento || "").trim(),
    diametroInterno: String(m.diametroInterno || "").trim(),
    diametroExterno: String(m.diametroExterno || "").trim(),
    largura: String(m.largura || "").trim(),
    perfil: String(m.perfil || "").trim(),
    material: String(m.material || "").trim(),
    potencia: String(m.potencia || "").trim(),
    tensao: String(m.tensao || "").trim()
  };
}

function p3202Base() {
  const arr = MATERIALS_FIXED_3202.map(p3202Norm);
  state.materiais = arr.slice();
  state._materials3202 = arr.slice();
  return arr;
}

function p3202Counts(rows) {
  const counts = {};
  rows.forEach(m => {
    const cat = String(m.categoria || "Outros");
    counts[cat] = (counts[cat] || 0) + 1;
  });
  return counts;
}

function p3202FilterSchema(cat) {
  if (cat === "Parafusos") return [
    {key:"tipo", label:"Tipo", kind:"select"},
    {key:"rosca", label:"Rosca", kind:"text", placeholder:"M8, M10, M12"},
    {key:"diametro", label:"Diâmetro", kind:"text"},
    {key:"comprimento", label:"Comprimento", kind:"text"}
  ];
  if (cat === "Rolamentos") return [
    {key:"diametroInterno", label:"Diâmetro interno", kind:"text"},
    {key:"diametroExterno", label:"Diâmetro externo", kind:"text"},
    {key:"largura", label:"Largura", kind:"text"}
  ];
  if (cat === "O-rings" || cat === "Retentores") return [
    {key:"diametroInterno", label:"Diâmetro interno", kind:"text"},
    {key:"diametroExterno", label:"Diâmetro externo", kind:"text"},
    {key:"perfil", label:"Perfil", kind:"text"},
    {key:"material", label:"Material", kind:"text"}
  ];
  if (cat === "Correias") return [
    {key:"tipo", label:"Tipo", kind:"text"},
    {key:"comprimento", label:"Comprimento", kind:"text"},
    {key:"perfil", label:"Perfil", kind:"text"}
  ];
  if (cat === "Resistências") return [
    {key:"potencia", label:"Potência (W)", kind:"text"},
    {key:"tensao", label:"Tensão (V)", kind:"text"}
  ];
  return [];
}

function p3202RenderDebug(extra) {
  let box = document.getElementById("debugBox");
  if (!box) {
    box = document.createElement("div");
    box.id = "debugBox";
    document.body.appendChild(box);
  }
  const base = (state._materials3202 || []).length;
  const catNode = document.getElementById("taskMaterialCategorySelect");
  const catCount = catNode && catNode.options ? catNode.options.length : 0;
  const results = document.querySelectorAll("#taskMaterialSearchResults .item").length;
  box.innerHTML = "versão: 32.0.2<br>base: " + base + "<br>categorias: " + catCount + "<br>resultados: " + results + "<br>" + (extra || "");
}

function p3202RenderCategories() {
  const sel = document.getElementById("taskMaterialCategorySelect");
  if (!sel) return;
  const rows = state._materials3202 || [];
  const counts = p3202Counts(rows);
  const ordered = Object.keys(counts).sort((a,b) => a.localeCompare(b, "pt-BR"));
  const current = sel.value || "";
  sel.innerHTML = `<option value="">Todos (${rows.length})</option>` + ordered.map(cat =>
    `<option value="${p3202Safe(cat)}">${p3202Safe(cat)} (${counts[cat]})</option>`
  ).join("");
  if (current && counts[current]) sel.value = current;
}

function p3202RenderTechFilters() {
  const cat = String(document.getElementById("taskMaterialCategorySelect")?.value || "");
  const wrap = document.getElementById("taskMaterialTechFiltersWrap");
  const box = document.getElementById("taskMaterialTechFilters");
  const title = document.getElementById("taskMaterialTechTitle");
  if (!wrap || !box) return;
  const schema = p3202FilterSchema(cat);
  if (title) title.textContent = cat ? "Filtros técnicos - " + cat : "Filtros técnicos";
  if (!schema.length) {
    wrap.classList.add("hidden");
    box.innerHTML = "";
    return;
  }
  wrap.classList.remove("hidden");
  const rows = (state._materials3202 || []).filter(m => m.categoria === cat);
  box.innerHTML = schema.map(f => {
    if (f.kind === "select") {
      const opts = [...new Set(rows.map(r => String(r[f.key] || "").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
      return `<label>${p3202Safe(f.label)}</label><select id="p3202_filter_${p3202Safe(f.key)}"><option value="">Todos</option>${opts.map(v=>`<option value="${p3202Safe(v)}">${p3202Safe(v)}</option>`).join("")}</select>`;
    }
    return `<label>${p3202Safe(f.label)}</label><input id="p3202_filter_${p3202Safe(f.key)}" type="text" placeholder="${p3202Safe(f.placeholder || "")}" />`;
  }).join("");
}

function p3202CurrentFilters() {
  const cat = String(document.getElementById("taskMaterialCategorySelect")?.value || "");
  const schema = p3202FilterSchema(cat);
  const out = {};
  schema.forEach(f => out[f.key] = String(document.getElementById("p3202_filter_" + f.key)?.value || "").trim().toLowerCase());
  return out;
}

function p3202Meta(m) {
  const parts = [m.unidade || "PC", m.categoria || "Outros"];
  if (m.tipo) parts.push(m.tipo);
  if (m.rosca) parts.push(m.rosca);
  if (m.diametroInterno) parts.push("DI " + m.diametroInterno);
  if (m.diametroExterno) parts.push("DE " + m.diametroExterno);
  if (m.diametro) parts.push("Ø " + m.diametro);
  if (m.largura) parts.push("Larg " + m.largura);
  if (m.comprimento) parts.push("Comp " + m.comprimento);
  if (m.perfil) parts.push(m.perfil);
  if (m.material) parts.push(m.material);
  if (m.potencia) parts.push(m.potencia + "W");
  if (m.tensao) parts.push(m.tensao + "V");
  return parts.join(" • ");
}

function p3202Query() {
  const rows = (state._materials3202 || []).slice();
  const q = String(document.getElementById("taskMaterialSearch")?.value || "").trim().toLowerCase();
  const cat = String(document.getElementById("taskMaterialCategorySelect")?.value || "");
  const filters = p3202CurrentFilters();
  let out = rows;
  if (cat) out = out.filter(r => String(r.categoria) === cat);
  Object.entries(filters).forEach(([k,v]) => {
    if (!v) return;
    out = out.filter(r => String(r[k] || "").toLowerCase().includes(v));
  });
  if (!q) return out.slice(0, 80);
  const tokens = q.split(/\s+/).filter(Boolean);
  return out.map(r => {
    const hay = [r.codigo,r.nome,r.categoria,r.tipo,r.rosca,r.diametro,r.comprimento,r.material,r.perfil].join(" ").toLowerCase();
    let score = 0;
    if (String(r.codigo).toLowerCase() === q) score += 80;
    if (String(r.codigo).toLowerCase().includes(q)) score += 35;
    if (String(r.nome).toLowerCase().startsWith(q)) score += 25;
    if (String(r.nome).toLowerCase().includes(q)) score += 15;
    if (String(r.categoria).toLowerCase().includes(q)) score += 8;
    tokens.forEach(t => { if (hay.includes(t)) score += 5; });
    return {...r, _score: score};
  }).filter(r => r._score > 0)
    .sort((a,b) => b._score - a._score || String(a.nome).localeCompare(String(b.nome), "pt-BR"))
    .slice(0, 80);
}

function p3202Pick(id) {
  const row = (state._materials3202 || []).find(r => String(r.id) === String(id));
  if (!row) return;
  document.querySelectorAll("#taskMaterialSearchResults .item").forEach(n => n.classList.remove("selected"));
  const node = document.querySelector('#taskMaterialSearchResults .item[data-id="' + String(id).replace(/"/g, '\"') + '"]');
  if (node) node.classList.add("selected");
  const sel = document.getElementById("taskMaterialSelect");
  const picked = document.getElementById("taskMaterialPicked");
  if (sel) sel.innerHTML = `<option value="${p3202Safe(row.id)}">${p3202Safe(row.codigo)} • ${p3202Safe(row.nome)}</option>`;
  if (picked) picked.textContent = "Selecionado: " + row.codigo + " • " + row.nome;
}

window.pickTaskMaterial3110 = p3202Pick;
window.pickTaskMaterial = p3202Pick;

function p3202RenderResults() {
  const box = document.getElementById("taskMaterialSearchResults");
  if (!box) return;
  const rows = p3202Query();
  box.innerHTML = rows.length ? rows.map(m => `
    <div class="item" data-id="${p3202Safe(String(m.id))}" onclick="window.pickTaskMaterial3110('${p3202Safe(String(m.id))}')">
      <strong>${p3202Safe(m.codigo)}</strong>
      <div>${p3202Safe(m.nome)}</div>
      <div class="helper-text">${p3202Safe(p3202Meta(m))}</div>
    </div>
  `).join("") : `<div class="helper-text">Nenhum material encontrado.</div>`;
  p3202RenderDebug("motor fixo interno carregado");
}

function p3202AddSelected() {
  const sel = document.getElementById("taskMaterialSelect");
  const id = String(sel?.value || "");
  if (!id) return;
  const row = (state._materials3202 || []).find(r => String(r.id) === id);
  if (!row) return;
  if (!Array.isArray(state.selectedMaterials)) state.selectedMaterials = [];
  const qty = Math.max(1, Number(document.getElementById("taskMaterialQty")?.value || 1));
  if (state.selectedMaterials.some(x => String(x.codigo || "") === String(row.codigo))) return;
  state.selectedMaterials.push({
    codigo: row.codigo,
    descricao: row.nome,
    nome: row.nome,
    categoria: row.categoria,
    quantidade: qty
  });
  if (typeof renderSelectedMaterials === "function") renderSelectedMaterials();
}

function p3202ClearSelected() {
  state.selectedMaterials = [];
  if (typeof renderSelectedMaterials === "function") renderSelectedMaterials();
  const picked = document.getElementById("taskMaterialPicked");
  const sel = document.getElementById("taskMaterialSelect");
  if (picked) picked.textContent = "⬇️ Toque em um material para selecionar";
  if (sel) sel.innerHTML = `<option value="">Nenhum material selecionado</option>`;
}

function p3202Bind() {
  const search = document.getElementById("taskMaterialSearch");
  const cat = document.getElementById("taskMaterialCategorySelect");
  const apply = document.getElementById("btnApplyTaskMaterialFilters");
  const clearFilters = document.getElementById("btnClearTaskMaterialFilters");
  const add = document.getElementById("btnAddTaskMaterial");
  const clearMat = document.getElementById("btnClearTaskMaterials");
  const tech = document.getElementById("taskMaterialTechFilters");
  const clone = document.getElementById("btnToggleTaskFiltersClone");
  const toggle = document.getElementById("btnToggleTaskFilters");

  if (search && !search.dataset.p3202) {
    search.dataset.p3202 = "1";
    search.addEventListener("input", p3202RenderResults);
  }
  if (cat && !cat.dataset.p3202) {
    cat.dataset.p3202 = "1";
    cat.addEventListener("change", () => {
      p3202RenderTechFilters();
      p3202RenderResults();
    });
  }
  if (apply && !apply.dataset.p3202) {
    apply.dataset.p3202 = "1";
    apply.addEventListener("click", p3202RenderResults);
  }
  if (clearFilters && !clearFilters.dataset.p3202) {
    clearFilters.dataset.p3202 = "1";
    clearFilters.addEventListener("click", () => {
      document.querySelectorAll('#taskMaterialTechFilters input, #taskMaterialTechFilters select').forEach(n => n.value = "");
      p3202RenderResults();
    });
  }
  if (tech && !tech.dataset.p3202) {
    tech.dataset.p3202 = "1";
    tech.addEventListener("input", p3202RenderResults);
    tech.addEventListener("change", p3202RenderResults);
  }
  if (add && !add.dataset.p3202) {
    add.dataset.p3202 = "1";
    add.addEventListener("click", p3202AddSelected);
  }
  if (clearMat && !clearMat.dataset.p3202) {
    clearMat.dataset.p3202 = "1";
    clearMat.addEventListener("click", p3202ClearSelected);
  }
  if (clone && !clone.dataset.p3202) {
    clone.dataset.p3202 = "1";
    clone.addEventListener("click", () => setTimeout(p3202RenderTechFilters, 20));
  }
  if (toggle && !toggle.dataset.p3202) {
    toggle.dataset.p3202 = "1";
    toggle.addEventListener("click", () => setTimeout(p3202RenderTechFilters, 20));
  }
}

async function ensureMaterialEngine3202() {
  p3202Base();
  if (typeof ensureMaterialLegacyUI3105 === "function") {
    try { ensureMaterialLegacyUI3105(); } catch(e) {}
  }
  p3202RenderCategories();
  p3202RenderTechFilters();
  p3202RenderResults();
  p3202Bind();
}

window.ensureMaterialEngine3202 = ensureMaterialEngine3202;

(function install3202() {
  const oldSetView = (typeof setView === "function") ? setView : null;
  if (oldSetView && !window.__PROM_3202_VIEW) {
    window.__PROM_3202_VIEW = true;
    setView = function(view) {
      const r = oldSetView.call(this, view);
      if (view === "pendencias") {
        setTimeout(ensureMaterialEngine3202, 0);
        setTimeout(ensureMaterialEngine3202, 300);
        setTimeout(ensureMaterialEngine3202, 900);
      }
      return r;
    };
  }

  const oldRenderAll = (typeof renderAll === "function") ? renderAll : null;
  if (oldRenderAll && !window.__PROM_3202_RENDER) {
    window.__PROM_3202_RENDER = true;
    renderAll = function() {
      const r = oldRenderAll.apply(this, arguments);
      setTimeout(ensureMaterialEngine3202, 0);
      return r;
    };
  }

  document.addEventListener("DOMContentLoaded", () => {
    setTimeout(ensureMaterialEngine3202, 180);
    setTimeout(ensureMaterialEngine3202, 700);
    setTimeout(ensureMaterialEngine3202, 1400);
  });
})();


// ===== 32.0.3 BLINDADO CONTRA CONFLITO DE DOM =====
(function install3203DomGuard(){
  function p3203FindVisible(selectors){
    const nodes = [];
    selectors.forEach(sel=>{
      try { document.querySelectorAll(sel).forEach(n=>nodes.push(n)); } catch(e){}
    });
    const uniq = [...new Set(nodes)];
    if(!uniq.length) return null;
    const scored = uniq.map(n=>{
      const r = n.getBoundingClientRect();
      const style = window.getComputedStyle(n);
      const visible = style.display !== "none" && style.visibility !== "hidden" && r.width > 10 && r.height > 10;
      const score = (visible ? 1000 : 0) + Math.max(0, r.width) + Math.max(0, r.height);
      return {n, score};
    }).sort((a,b)=>b.score-a.score);
    return scored[0]?.n || uniq[0];
  }

  function p3203Els(){
    return {
      search: p3203FindVisible(["#taskMaterialSearch", ".task-material-search", "input[name='taskMaterialSearch']"]),
      category: p3203FindVisible(["#taskMaterialCategorySelect", ".taskMaterialCategorySelect", "select[name='taskMaterialCategorySelect']"]),
      results: p3203FindVisible(["#taskMaterialSearchResults", ".taskMaterialSearchResults", ".task-material-results"]),
      techWrap: p3203FindVisible(["#taskMaterialTechFiltersWrap", ".taskMaterialTechFiltersWrap", ".task-material-tech-wrap"]),
      techBox: p3203FindVisible(["#taskMaterialTechFilters", ".taskMaterialTechFilters", ".task-material-tech"]),
      techTitle: p3203FindVisible(["#taskMaterialTechTitle", ".taskMaterialTechTitle"]),
      picked: p3203FindVisible(["#taskMaterialPicked", ".taskMaterialPicked"]),
      select: p3203FindVisible(["#taskMaterialSelect", ".taskMaterialSelect"]),
      qty: p3203FindVisible(["#taskMaterialQty", ".taskMaterialQty"]),
      addBtn: p3203FindVisible(["#btnAddTaskMaterial", ".btnAddTaskMaterial"]),
      clearBtn: p3203FindVisible(["#btnClearTaskMaterials", ".btnClearTaskMaterials"]),
      applyFilters: p3203FindVisible(["#btnApplyTaskMaterialFilters", ".btnApplyTaskMaterialFilters"]),
      clearFilters: p3203FindVisible(["#btnClearTaskMaterialFilters", ".btnClearTaskMaterialFilters"])
    };
  }

  function p3203Safe(v){
    return String(v == null ? "" : v)
      .replace(/&/g,"&amp;")
      .replace(/</g,"&lt;")
      .replace(/>/g,"&gt;")
      .replace(/"/g,"&quot;");
  }

  function p3203Base(){
    if(Array.isArray(window.MATERIALS_FIXED_3202) && window.MATERIALS_FIXED_3202.length){
      const arr = window.MATERIALS_FIXED_3202.map(m=> typeof p3202Norm === "function" ? p3202Norm(m) : ({...m, id:String(m.id||m.codigo||"")}));
      state.materiais = arr.slice();
      state._materials3202 = arr.slice();
      return arr;
    }
    if(Array.isArray(state._materials3202) && state._materials3202.length) return state._materials3202;
    return Array.isArray(state.materiais) ? state.materiais : [];
  }

  function p3203Counts(rows){
    const counts = {};
    rows.forEach(m => {
      const c = String(m.categoria || "Outros");
      counts[c] = (counts[c] || 0) + 1;
    });
    return counts;
  }

  function p3203Schema(cat){
    if (typeof p3202FilterSchema === "function") return p3202FilterSchema(cat);
    return [];
  }

  function p3203CurrentFilters(els){
    const schema = p3203Schema(String(els.category?.value || ""));
    const out = {};
    schema.forEach(f=>{
      const node = document.getElementById("p3202_filter_" + f.key) || document.querySelector(".p3202_filter_" + f.key);
      out[f.key] = String(node?.value || "").trim().toLowerCase();
    });
    return out;
  }

  function p3203Meta(m){
    if(typeof p3202Meta === "function") return p3202Meta(m);
    return [m.unidade || "PC", m.categoria || "Outros"].join(" • ");
  }

  function p3203RenderCategories(){
    const els = p3203Els();
    const sel = els.category;
    if(!sel) return;
    const rows = p3203Base();
    const counts = p3203Counts(rows);
    const ordered = Object.keys(counts).sort((a,b)=>a.localeCompare(b, "pt-BR"));
    const cur = sel.value || "";
    sel.innerHTML = `<option value="">Todos (${rows.length})</option>` + ordered.map(cat => `<option value="${p3203Safe(cat)}">${p3203Safe(cat)} (${counts[cat]})</option>`).join("");
    if(cur && counts[cur]) sel.value = cur;
  }

  function p3203RenderTechFilters(){
    const els = p3203Els();
    const cat = String(els.category?.value || "");
    const wrap = els.techWrap;
    const box = els.techBox;
    const title = els.techTitle;
    if(!wrap || !box) return;
    const schema = p3203Schema(cat);
    if(title) title.textContent = cat ? `Filtros técnicos - ${cat}` : "Filtros técnicos";
    if(!schema.length){
      wrap.classList.add("hidden");
      box.innerHTML = "";
      return;
    }
    wrap.classList.remove("hidden");
    const rows = p3203Base().filter(r => String(r.categoria || "") === cat);
    box.innerHTML = schema.map(f=>{
      if(f.kind === "select"){
        const opts = [...new Set(rows.map(r=>String(r[f.key] || "").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b, "pt-BR"));
        return `<label>${p3203Safe(f.label)}</label><select id="p3202_filter_${p3203Safe(f.key)}" class="p3202_filter_${p3203Safe(f.key)}"><option value="">Todos</option>${opts.map(v=>`<option value="${p3203Safe(v)}">${p3203Safe(v)}</option>`).join("")}</select>`;
      }
      return `<label>${p3203Safe(f.label)}</label><input id="p3202_filter_${p3203Safe(f.key)}" class="p3202_filter_${p3203Safe(f.key)}" type="text" placeholder="${p3203Safe(f.placeholder || "")}" />`;
    }).join("");
  }

  function p3203Query(){
    const els = p3203Els();
    let rows = p3203Base().slice();
    const q = String(els.search?.value || "").trim().toLowerCase();
    const cat = String(els.category?.value || "");
    if(cat) rows = rows.filter(r => String(r.categoria || "") === cat);
    const filters = p3203CurrentFilters(els);
    Object.entries(filters).forEach(([k,v])=>{
      if(!v) return;
      rows = rows.filter(r => String(r[k] || "").toLowerCase().includes(v));
    });
    if(!q) return rows.slice(0, 80);
    const tokens = q.split(/\s+/).filter(Boolean);
    return rows.map(r=>{
      const hay = [r.codigo,r.nome,r.categoria,r.tipo,r.rosca,r.diametro,r.comprimento,r.material,r.perfil].join(" ").toLowerCase();
      let score = 0;
      if(String(r.codigo).toLowerCase() === q) score += 80;
      if(String(r.codigo).toLowerCase().includes(q)) score += 35;
      if(String(r.nome).toLowerCase().startsWith(q)) score += 25;
      if(String(r.nome).toLowerCase().includes(q)) score += 15;
      if(String(r.categoria).toLowerCase().includes(q)) score += 8;
      tokens.forEach(t=>{ if(hay.includes(t)) score += 5; });
      return {...r, _score: score};
    }).filter(r=>r._score > 0).sort((a,b)=>b._score-a._score || String(a.nome).localeCompare(String(b.nome), "pt-BR")).slice(0, 80);
  }

  function p3203Pick(id){
    const els = p3203Els();
    const row = p3203Base().find(r => String(r.id || r.codigo || "") === String(id));
    if(!row) return;
    if(els.results){
      els.results.querySelectorAll(".item").forEach(n=>n.classList.remove("selected"));
      const safeId = String(id).replace(/"/g, '\\"');
      const node = els.results.querySelector(`.item[data-id="${safeId}"]`);
      if(node) node.classList.add("selected");
    }
    if(els.select) els.select.innerHTML = `<option value="${p3203Safe(row.id)}">${p3203Safe(row.codigo)} • ${p3203Safe(row.nome)}</option>`;
    if(els.picked) els.picked.textContent = `Selecionado: ${row.codigo} • ${row.nome}`;
  }

  window.pickTaskMaterial3203 = p3203Pick;
  window.pickTaskMaterial3110 = p3203Pick;
  window.pickTaskMaterial = p3203Pick;

  function p3203RenderResults(){
    const els = p3203Els();
    const box = els.results;
    if(!box) return;
    const rows = p3203Query();
    box.innerHTML = rows.length ? rows.map(m => `
      <div class="item" data-id="${p3203Safe(String(m.id || m.codigo))}" onclick="window.pickTaskMaterial3203('${p3203Safe(String(m.id || m.codigo))}')">
        <strong>${p3203Safe(m.codigo)}</strong>
        <div>${p3203Safe(m.nome)}</div>
        <div class="helper-text">${p3203Safe(p3203Meta(m))}</div>
      </div>
    `).join("") : `<div class="helper-text">Nenhum material encontrado.</div>`;
    if(typeof p3202RenderDebug === "function"){
      p3202RenderDebug("32.0.3 DOM blindado ativo");
    }
  }

  function p3203Bind(){
    const els = p3203Els();
    if(els.search && !els.search.dataset.p3203){
      els.search.dataset.p3203 = "1";
      els.search.addEventListener("input", p3203RenderResults);
    }
    if(els.category && !els.category.dataset.p3203){
      els.category.dataset.p3203 = "1";
      els.category.addEventListener("change", ()=>{
        p3203RenderTechFilters();
        p3203RenderResults();
      });
    }
    if(els.techBox && !els.techBox.dataset.p3203){
      els.techBox.dataset.p3203 = "1";
      els.techBox.addEventListener("input", p3203RenderResults);
      els.techBox.addEventListener("change", p3203RenderResults);
    }
    if(els.applyFilters && !els.applyFilters.dataset.p3203){
      els.applyFilters.dataset.p3203 = "1";
      els.applyFilters.addEventListener("click", p3203RenderResults);
    }
    if(els.clearFilters && !els.clearFilters.dataset.p3203){
      els.clearFilters.dataset.p3203 = "1";
      els.clearFilters.addEventListener("click", ()=>{
        document.querySelectorAll('#taskMaterialTechFilters input, #taskMaterialTechFilters select, .taskMaterialTechFilters input, .taskMaterialTechFilters select').forEach(n=>n.value="");
        p3203RenderResults();
      });
    }
    if(els.addBtn && !els.addBtn.dataset.p3203 && typeof p3202AddSelected === "function"){
      els.addBtn.dataset.p3203 = "1";
      els.addBtn.addEventListener("click", p3202AddSelected);
    }
    if(els.clearBtn && !els.clearBtn.dataset.p3203 && typeof p3202ClearSelected === "function"){
      els.clearBtn.dataset.p3203 = "1";
      els.clearBtn.addEventListener("click", p3202ClearSelected);
    }
  }

  async function ensureMaterialEngine3203(){
    p3203Base();
    if(typeof ensureMaterialLegacyUI3105 === "function"){
      try { ensureMaterialLegacyUI3105(); } catch(e){}
    }
    p3203RenderCategories();
    p3203RenderTechFilters();
    p3203RenderResults();
    p3203Bind();
    if(typeof p3202RenderDebug === "function"){
      const els = p3203Els();
      const ct = els.category ? (els.category.options?.length || 0) : 0;
      p3202RenderDebug(`32.0.3 • categoria visível: ${ct}`);
    }
  }

  window.ensureMaterialEngine3203 = ensureMaterialEngine3203;

  const oldSetView3203 = (typeof setView === "function") ? setView : null;
  if(oldSetView3203 && !window.__PROM_3203_VIEW){
    window.__PROM_3203_VIEW = true;
    setView = function(view){
      const r = oldSetView3203.call(this, view);
      if(view === "pendencias"){
        setTimeout(ensureMaterialEngine3203, 0);
        setTimeout(ensureMaterialEngine3203, 300);
        setTimeout(ensureMaterialEngine3203, 900);
      }
      return r;
    };
  }

  const oldRenderAll3203 = (typeof renderAll === "function") ? renderAll : null;
  if(oldRenderAll3203 && !window.__PROM_3203_RENDER){
    window.__PROM_3203_RENDER = true;
    renderAll = function(){
      const r = oldRenderAll3203.apply(this, arguments);
      setTimeout(ensureMaterialEngine3203, 0);
      return r;
    };
  }

  document.addEventListener("DOMContentLoaded", ()=>{
    setTimeout(ensureMaterialEngine3203, 180);
    setTimeout(ensureMaterialEngine3203, 700);
    setTimeout(ensureMaterialEngine3203, 1400);
  });
})();
