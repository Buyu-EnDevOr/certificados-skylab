/**
 * ============================================================================
 * 1. CONFIGURAÇÃO DO FIREBASE (PROJETO: certificados-8a23e)
 * ============================================================================
 * Lembre-se de restringir esta API Key por HTTP Referrer no Google Cloud Console.
 */
const firebaseConfig = {
  apiKey: "AIzaSyDJqhH859FJcI7qS5JEP2l9lcFAXtspzIk",
  authDomain: "certificados-8a23e.firebaseapp.com",
  projectId: "certificados-8a23e",
  storageBucket: "certificados-8a23e.firebasestorage.app",
  messagingSenderId: "384791889838",
  appId: "1:384791889838:web:c37d9984f88789a94b6a3f"
};

const isFirebaseReady = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);
const ADMIN_EMAIL = "pedroeliasm08@gmail.com";

/**
 * ============================================================================
 * 2. MAPA DAS 4 ÁREAS ACADÊMICAS E UTILITÁRIOS DE SEGURANÇA
 * ============================================================================
 */
const AREAS = {
  complementares: {
    key: "complementares",
    label: "Horas Complementares",
    short: "Complementares",
    categoryValue: "Complementares",
    color: "#06b6d4",
    badgeClass: "",
    dotClass: "dot--complementares"
  },
  extensao: {
    key: "extensao",
    label: "Projetos de Extensão",
    short: "Extensão",
    categoryValue: "Extensão",
    color: "#8b5cf6",
    badgeClass: "badge--extensao",
    dotClass: "dot--extensao"
  },
  pesquisa: {
    key: "pesquisa",
    label: "Projetos de Pesquisa",
    short: "Pesquisa",
    categoryValue: "Pesquisa",
    color: "#34d399",
    badgeClass: "badge--pesquisa",
    dotClass: "dot--pesquisa"
  },
  monitoria: {
    key: "monitoria",
    label: "Monitoria",
    short: "Monitoria",
    categoryValue: "Monitoria",
    color: "#fbbf24",
    badgeClass: "badge--monitoria",
    dotClass: "dot--monitoria"
  },
  // Certificado fora da faculdade: guardado no cofre, mas NÃO conta horas,
  // NÃO entra nas metas/quotas e NÃO aparece no gráfico nem no dossiê PDF.
  naocurricular: {
    key: "naocurricular",
    label: "Não Curriculares",
    short: "Não curricular",
    categoryValue: "Não curricular",
    color: "#94a3b8",
    badgeClass: "badge--naocurricular",
    dotClass: "dot--naocurricular"
  }
};

// Áreas curriculares (contam horas, têm meta e aparecem no gráfico)
const AREA_KEYS = ["complementares", "extensao", "pesquisa", "monitoria"];
// Todas as prateleiras do cofre, incluindo os não curriculares
const SHELF_KEYS = [...AREA_KEYS, "naocurricular"];

function isNonCurricular(categoryStr) {
  return normalizeAreaKey(categoryStr) === "naocurricular";
}
const SAFE_DATA_URL_REGEX = /^data:(image\/(jpeg|png|webp)|application\/pdf);base64,[A-Za-z0-9+/=]+$/;

function isSafeDataUrl(value) {
  return typeof value === "string" && SAFE_DATA_URL_REGEX.test(value);
}

function dataUrlToBlobUrl(dataUrl) {
  if (!isSafeDataUrl(dataUrl)) return null;
  const [header, base64] = dataUrl.split(",");
  const mimeMatch = header.match(/^data:([^;]+);base64$/);
  if (!mimeMatch) return null;

  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeMatch[1] });
  return URL.createObjectURL(blob);
}

function normalizeAreaKey(categoryStr) {
  const clean = String(categoryStr || "").toLowerCase();
  if (clean.includes("não curricular") || clean.includes("nao curricular")) return "naocurricular";
  if (clean.includes("extens")) return "extensao";
  if (clean.includes("pesquis")) return "pesquisa";
  if (clean.includes("monitor") || clean.includes("estág") || clean.includes("estag")) return "monitoria";
  return "complementares";
}

function normalizeUserQuotas(profile) {
  if (profile.quotas && typeof profile.quotas === "object") {
    return {
      complementares: Math.min(2000, Math.max(0, Number(profile.quotas.complementares) || 0)),
      extensao: Math.min(2000, Math.max(0, Number(profile.quotas.extensao) || 0)),
      pesquisa: Math.min(2000, Math.max(0, Number(profile.quotas.pesquisa) || 0)),
      monitoria: Math.min(2000, Math.max(0, Number(profile.quotas.monitoria) || 0))
    };
  }
  return {
    complementares: Math.min(2000, Math.max(0, Number(profile.quota) || 200)),
    extensao: 0,
    pesquisa: 0,
    monitoria: 0
  };
}

function getTotalQuota(quotas) {
  return AREA_KEYS.reduce((sum, key) => sum + (Number(quotas[key]) || 0), 0);
}

function estimateSizeKB(dataUrl) {
  if (!dataUrl) return 0;
  return Math.max(1, Math.round((dataUrl.length * 3) / 4 / 1024));
}

function buildCleanUserPayload(profile) {
  const quotas = normalizeUserQuotas(profile);
  const payload = {
    course: String(profile.course || "Graduação").trim().slice(0, 120),
    quota: getTotalQuota(quotas),
    quotas,
    termsAccepted: Boolean(profile.termsAccepted),
    updatedAt: Date.now()
  };
  if (typeof profile.termsAcceptedAt === "number") {
    payload.termsAcceptedAt = profile.termsAcceptedAt;
  }
  return payload;
}

/**
 * ============================================================================
 * 3. VALIDAÇÃO DE ASSINATURA BINÁRIA (MAGIC BYTES) + COMPRESSOR DE IMAGEM
 * ============================================================================
 */
async function readHeaderBytes(file, length = 12) {
  const buffer = await file.slice(0, length).arrayBuffer();
  return new Uint8Array(buffer);
}

function matchesPdfMagic(bytes) {
  // %PDF-
  return bytes.length >= 5
    && bytes[0] === 0x25
    && bytes[1] === 0x50
    && bytes[2] === 0x44
    && bytes[3] === 0x46
    && bytes[4] === 0x2D;
}

function matchesImageMagic(bytes) {
  if (bytes.length < 12) return false;
  // JPEG: FF D8 FF
  const isJpeg = bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47;
  // WEBP: RIFF....WEBP
  const isWebp = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  // GIF: GIF8
  const isGif = bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38;
  return isJpeg || isPng || isWebp || isGif;
}

async function compressFileToDataUrl(file) {
  const header = await readHeaderBytes(file, 12);

  if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
    if (!matchesPdfMagic(header)) {
      throw new Error("Arquivo inválido: o documento enviado não é um PDF verdadeiro.");
    }
    if (file.size > 650 * 1024) {
      throw new Error("Para PDFs acima de 650KB, tire um print ou foto do certificado para compressão automática.");
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (!isSafeDataUrl(reader.result)) {
          reject(new Error("Formato de arquivo PDF rejeitado pela validação de segurança."));
          return;
        }
        resolve(reader.result);
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  if (!matchesImageMagic(header)) {
    throw new Error("Arquivo inválido: envie apenas imagens reais (JPG, PNG ou WebP) ou PDF.");
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const MAX_WIDTH = 1400;
      const MAX_HEIGHT = 1400;
      let { width, height } = img;

      if (width > MAX_WIDTH || height > MAX_HEIGHT) {
        const ratio = Math.min(MAX_WIDTH / width, MAX_HEIGHT / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);

      const compressed = canvas.toDataURL("image/jpeg", 0.78);
      if (compressed.length > 950000 || !isSafeDataUrl(compressed)) {
        reject(new Error("A imagem continuou muito grande após compressão. Tente enviar um print da tela."));
        return;
      }
      resolve(compressed);
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Não foi possível processar esta imagem."));
    };

    img.src = objectUrl;
  });
}

/**
 * ============================================================================
 * 4. LEITOR LEGADO PARA CERTIFICADOS SALVOS ANTES DA ATUALIZAÇÃO DE SEGURANÇA
 * ============================================================================
 * Novos certificados são salvos em schema limpo validado pelo Firestore Rules.
 */
async function decryptLegacyMeta(uid, cipherMeta, ivBase64) {
  try {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      "raw",
      enc.encode(uid + "_CHRONOS_KEY_2026"),
      { name: "PBKDF2" },
      false,
      ["deriveKey"]
    );
    const key = await crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        salt: enc.encode("chronos-academic-salt"),
        iterations: 100000,
        hash: "SHA-256"
      },
      keyMaterial,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"]
    );
    const iv = Uint8Array.from(atob(ivBase64), (c) => c.charCodeAt(0));
    const cipherBytes = Uint8Array.from(atob(cipherMeta), (c) => c.charCodeAt(0));
    const decryptedBuffer = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipherBytes);
    return JSON.parse(new TextDecoder().decode(decryptedBuffer));
  } catch {
    return { name: "Certificado", fileName: "certificado.jpg" };
  }
}

/**
 * ============================================================================
 * 5. CACHE LOCAL INDEXEDDB (COM EXPURGO COMPLETO NO LOGOUT)
 * ============================================================================
 */
const DB_NAME = "ChronosZeroFrictionDB";
const STORE_CERTS = "certificates";

function openLocalDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_CERTS)) {
        db.createObjectStore(STORE_CERTS, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveLocalCert(cert) {
  const db = await openLocalDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CERTS, "readwrite");
    tx.objectStore(STORE_CERTS).put(cert);
    tx.oncomplete = () => {
      db.close();
      resolve(cert);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

async function getLocalCerts(userId) {
  const db = await openLocalDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CERTS, "readonly");
    const req = tx.objectStore(STORE_CERTS).getAll();
    req.onsuccess = () => {
      db.close();
      const list = (req.result || []).filter((c) => c.userId === userId);
      resolve(list.sort((a, b) => b.createdAt - a.createdAt));
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

async function deleteLocalCert(id) {
  const db = await openLocalDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CERTS, "readwrite");
    tx.objectStore(STORE_CERTS).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

async function clearAllLocalData() {
  try {
    const db = await openLocalDB();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_CERTS, "readwrite");
      tx.objectStore(STORE_CERTS).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Fallback direto para apagar banco
  }
  await new Promise((resolve) => {
    const delReq = indexedDB.deleteDatabase(DB_NAME);
    delReq.onsuccess = resolve;
    delReq.onerror = resolve;
    delReq.onblocked = resolve;
  });
}

/**
 * ============================================================================
 * 6. GERADOR DE RELATÓRIO COMPLETO EM PDF (COM RESUMO DAS 4 ÁREAS)
 * ============================================================================
 */
async function generateCompletePdfReport(profile, certificates) {
  if (!window.jspdf) {
    alert("Biblioteca de PDF ainda carregando. Verifique sua conexão e tente novamente.");
    return;
  }

  if (certificates.length === 0) {
    alert("Adicione pelo menos um certificado antes de gerar o relatório em PDF.");
    return;
  }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

  const quotas = normalizeUserQuotas(profile);
  const doneByArea = { complementares: 0, extensao: 0, pesquisa: 0, monitoria: 0 };
  // Dossiê é só curricular: não curriculares ficam fora da tabela, dos anexos e das somas
  const curricularCerts = certificates.filter((c) => !isNonCurricular(c.category));
  curricularCerts.forEach((c) => {
    doneByArea[normalizeAreaKey(c.category)] += Number(c.hours) || 0;
  });

  const totalQuota = getTotalQuota(quotas);
  const totalDone = AREA_KEYS.reduce((s, k) => s + doneByArea[k], 0);
  const emissionDate = new Date().toLocaleDateString("pt-BR");

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 210, 40, "F");

  doc.setTextColor(6, 182, 212);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("CHRONOS ACADÊMICO — DOSSIÊ DE INTEGRALIZAÇÃO CURRICULAR", 14, 14);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text("Relatório Geral de Atividades Acadêmicas", 14, 24);

  doc.setTextColor(148, 163, 184);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Curso: ${profile.course || "Graduação"}  |  Estudante: ${profile.email}  |  Emissão: ${emissionDate}`, 14, 33);

  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(14, 46, 182, 26, 3, 3, "FD");

  const colPositions = [20, 66, 112, 158];
  AREA_KEYS.forEach((key, idx) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(AREAS[key].short.toUpperCase(), colPositions[idx], 54);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(`${doneByArea[key]}h / ${quotas[key]}h`, colPositions[idx], 64);
  });

  let y = 84;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text("1. Quadro Detalhado de Certificados por Área", 14, y);
  y += 6;

  doc.setFillColor(30, 41, 59);
  doc.rect(14, y, 182, 8, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9);
  doc.text("Nº", 18, y + 5.5);
  doc.text("ATIVIDADE / PROJETO", 32, y + 5.5);
  doc.text("ÁREA", 128, y + 5.5);
  doc.text("DATA", 162, y + 5.5);
  doc.text("HORAS", 182, y + 5.5);
  y += 8;

  doc.setFont("helvetica", "normal");
  curricularCerts.forEach((cert, index) => {
    if (y > 265) {
      doc.addPage();
      y = 20;
    }

    if (index % 2 === 0) {
      doc.setFillColor(248, 250, 252);
      doc.rect(14, y, 182, 8, "F");
    }

    const areaInfo = AREAS[normalizeAreaKey(cert.category)];
    const numStr = String(index + 1).padStart(2, "0");
    const titleStr = cert.name.length > 48 ? cert.name.slice(0, 45) + "..." : cert.name;
    const dateStr = new Date(cert.createdAt).toLocaleDateString("pt-BR");

    doc.setTextColor(15, 23, 42);
    doc.text(`#${numStr}`, 18, y + 5.5);
    doc.text(titleStr, 32, y + 5.5);
    doc.text(areaInfo.short, 128, y + 5.5);
    doc.text(dateStr, 162, y + 5.5);

    doc.setFont("helvetica", "bold");
    doc.text(`${cert.hours}h`, 183, y + 5.5);
    doc.setFont("helvetica", "normal");

    y += 8;
  });

  doc.setFillColor(226, 232, 240);
  doc.rect(14, y, 182, 9, "F");
  doc.setFont("helvetica", "bold");
  doc.setTextColor(15, 23, 42);
  doc.text("TOTAL GERAL COMPUTADO", 18, y + 6);
  doc.text(`${totalDone}h / ${totalQuota}h`, 172, y + 6);

  for (let i = 0; i < curricularCerts.length; i++) {
    const cert = curricularCerts[i];
    if (!isSafeDataUrl(cert.fileData) || !cert.fileData.startsWith("data:image/")) continue;

    const areaInfo = AREAS[normalizeAreaKey(cert.category)];
    doc.addPage();

    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, 210, 26, "F");

    doc.setTextColor(6, 182, 212);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(`COMPROVANTE ANEXO #${String(i + 1).padStart(2, "0")} — ${areaInfo.label.toUpperCase()}`, 14, 10);

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(13);
    const cleanTitle = cert.name.length > 65 ? cert.name.slice(0, 62) + "..." : cert.name;
    doc.text(cleanTitle, 14, 19);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(71, 85, 105);
    doc.text(`Área: ${areaInfo.label}   |   Carga Horária Validada: +${cert.hours} horas`, 14, 35);

    try {
      const dims = await getImageDimensions(cert.fileData);
      const maxW = 182;
      const maxH = 230;
      const ratio = Math.min(maxW / dims.width, maxH / dims.height);
      const renderW = dims.width * ratio;
      const renderH = dims.height * ratio;
      const offsetX = 14 + (maxW - renderW) / 2;

      doc.setDrawColor(203, 213, 225);
      doc.rect(offsetX - 1, 41, renderW + 2, renderH + 2);
      doc.addImage(cert.fileData, "JPEG", offsetX, 42, renderW, renderH);
    } catch {
      doc.text("Imagem anexada em formato incompatível para pré-visualização.", 14, 50);
    }
  }

  const safeCourse = (profile.course || "Faculdade").replace(/[^a-zA-Z0-9_-]/g, "_");
  doc.save(`Relatorio_Academico_${safeCourse}.pdf`);
}

function getImageDimensions(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.width, height: img.height });
    img.onerror = reject;
    img.src = dataUrl;
  });
}

/**
 * ============================================================================
 * 7. FIREBASE AUTH + FIRESTORE
 * ============================================================================
 */
let fbApp = null;
let fbAuth = null;
let fbDb = null;

async function initFirebaseModules() {
  if (!isFirebaseReady) return null;
  if (fbApp) return { fbAuth, fbDb };

  const { initializeApp } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js");
  const { getAuth } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js");
  const { getFirestore } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js");

  fbApp = initializeApp(firebaseConfig);
  fbAuth = getAuth(fbApp);
  fbDb = getFirestore(fbApp);
  return { fbAuth, fbDb };
}

async function authenticateWithGoogle(registrationMeta = null) {
  const { GoogleAuthProvider, signInWithPopup } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js");
  const { doc, getDoc, setDoc } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js");
  const { fbAuth, fbDb } = await initFirebaseModules();

  const result = await signInWithPopup(fbAuth, new GoogleAuthProvider());
  const user = result.user;
  const userRef = doc(fbDb, "users", user.uid);
  const snap = await getDoc(userRef);

  let profile = {
    uid: user.uid,
    name: user.displayName || "Estudante",
    email: user.email,
    course: registrationMeta?.course || "Graduação",
    quotas: { complementares: 200, extensao: 0, pesquisa: 0, monitoria: 0 },
    termsAccepted: false,
    updatedAt: Date.now()
  };

  if (snap.exists() && !registrationMeta) {
    const cloudData = snap.data();
    profile = { ...profile, ...cloudData, uid: user.uid, email: user.email };
    profile.quotas = normalizeUserQuotas(profile);
  } else {
    if (snap.exists()) {
      const existing = snap.data();
      profile.quotas = normalizeUserQuotas(existing);
      profile.termsAccepted = Boolean(existing.termsAccepted);
      if (typeof existing.termsAcceptedAt === "number") {
        profile.termsAcceptedAt = existing.termsAcceptedAt;
      }
    }
    await setDoc(userRef, buildCleanUserPayload(profile));
  }

  window.location.href = "index.html";
}

/**
 * ============================================================================
 * 8. ROTEAMENTO DE PÁGINAS
 * ============================================================================
 */
const currentPage = document.body.dataset.page;

if (currentPage === "login") {
  const btnLogin = document.getElementById("btn-google-login");
  const alertBox = document.getElementById("auth-alert");

  btnLogin.addEventListener("click", async () => {
    try {
      alertBox.hidden = true;
      await authenticateWithGoogle(null);
    } catch (err) {
      alertBox.hidden = false;
      alertBox.textContent = `Erro no login (${err.code || "Auth"}): verifique os domínios autorizados no Firebase.`;
    }
  });
}

if (currentPage === "register") {
  const regForm = document.getElementById("register-form");
  const alertBox = document.getElementById("auth-alert");

  regForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const course = document.getElementById("reg-course").value.trim().slice(0, 120);

    try {
      alertBox.hidden = true;
      await authenticateWithGoogle({ course });
    } catch (err) {
      alertBox.hidden = false;
      alertBox.textContent = `Erro ao cadastrar (${err.code || "Auth"}): verifique os domínios autorizados no Firebase.`;
    }
  });
}

if (currentPage === "dashboard") {
  bootAuthenticatedDashboard();
}

/**
 * ============================================================================
 * 9. VERIFICAÇÃO REAL DE SESSÃO (onAuthStateChanged — SEM CONFIAR EM localStorage)
 * ============================================================================
 */
async function bootAuthenticatedDashboard() {
  const { onAuthStateChanged } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js");
  const { fbAuth } = await initFirebaseModules();

  let initialized = false;
  onAuthStateChanged(fbAuth, (firebaseUser) => {
    if (!firebaseUser) {
      localStorage.removeItem("chronos_user");
      window.location.href = "login.html";
      return;
    }
    if (!initialized) {
      initialized = true;
      initDashboard(firebaseUser);
    }
  });
}

/**
 * ============================================================================
 * 10. PAINEL PRINCIPAL (DOM SEGURO SEM innerHTML, PRATELEIRAS, FILTROS & ADMIN)
 * ============================================================================
 */
async function initDashboard(firebaseUser) {
  const profile = {
    uid: firebaseUser.uid,
    name: firebaseUser.displayName || "Estudante",
    email: firebaseUser.email || "",
    emailVerified: Boolean(firebaseUser.emailVerified),
    course: "Graduação",
    quotas: { complementares: 200, extensao: 0, pesquisa: 0, monitoria: 0 },
    termsAccepted: false
  };

  // Referências DOM
  const courseTitle = document.getElementById("user-course-title");
  const emailSubtitle = document.getElementById("user-display-email");
  const chartHeading = document.getElementById("chart-heading");
  const chartFilterLabel = document.getElementById("chart-filter-label");
  const chartLegend = document.getElementById("chart-legend");
  const chartPercent = document.getElementById("chart-percent");
  const statDone = document.getElementById("stat-done");
  const statLeft = document.getElementById("stat-left");
  const statTotal = document.getElementById("stat-total");
  const statusBadge = document.getElementById("status-badge");

  const segEls = {
    complementares: document.getElementById("seg-complementares"),
    extensao: document.getElementById("seg-extensao"),
    pesquisa: document.getElementById("seg-pesquisa"),
    monitoria: document.getElementById("seg-monitoria")
  };

  const btnChartMenu = document.getElementById("btn-chart-menu");
  const chartMenuList = document.getElementById("chart-menu-list");
  const btnVaultFilter = document.getElementById("btn-vault-filter");
  const vaultFilterMenu = document.getElementById("vault-filter-menu");
  const vaultFilterBadge = document.getElementById("vault-filter-badge");

  const vaultShelves = document.getElementById("vault-shelves");
  const searchInput = document.getElementById("search-input");

  const certForm = document.getElementById("cert-form");
  const certFileInput = document.getElementById("cert-file");
  const dropzoneText = document.getElementById("dropzone-text");
  const btnSubmitText = document.getElementById("btn-submit-text");
  const btnExportPdf = document.getElementById("btn-export-pdf");

  const quotaModal = document.getElementById("quota-modal");
  const quotaForm = document.getElementById("quota-form");
  const btnOpenQuota = document.getElementById("btn-open-quota");
  const btnCloseModal = document.getElementById("btn-close-modal");
  const btnLogout = document.getElementById("btn-logout");

  const previewModal = document.getElementById("preview-modal");
  const previewTitle = document.getElementById("preview-title");
  const previewBody = document.getElementById("preview-body");
  const btnClosePreview = document.getElementById("btn-close-preview");

  const editCertModal = document.getElementById("edit-cert-modal");
  const editCertForm = document.getElementById("edit-cert-form");
  const editCertId = document.getElementById("edit-cert-id");
  const editCertName = document.getElementById("edit-cert-name");
  const editCertCategory = document.getElementById("edit-cert-category");
  const editCertHours = document.getElementById("edit-cert-hours");
  const editCertFile = document.getElementById("edit-cert-file");
  const btnCloseEditCert = document.getElementById("btn-close-edit-cert");
  const btnSaveEditText = document.getElementById("btn-save-edit-text");

  const CIRCUMFERENCE = 2 * Math.PI * 92;
  let certificates = await getLocalCerts(profile.uid);
  let activeChartView = "all";
  let activeFilterType = "all";
  let activeSort = "newest";
  let searchQuery = "";
  let currentPreviewBlobUrl = null;

  // Controle de Abas
  const tabButtons = document.querySelectorAll("[data-tab-btn]");
  const tabPainel = document.getElementById("tab-painel");
  const tabFaq = document.getElementById("tab-faq");

  tabButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.dataset.tabBtn;
      tabButtons.forEach((b) => b.classList.toggle("active", b === btn));
      tabPainel.hidden = targetId !== "tab-painel";
      tabFaq.hidden = targetId !== "tab-faq";
    });
  });

  // Controle das Setinhas (Dropdowns)
  function toggleDropdown(btn, menu) {
    const isOpen = !menu.hidden;
    chartMenuList.hidden = true;
    btnChartMenu.setAttribute("aria-expanded", "false");
    vaultFilterMenu.hidden = true;
    btnVaultFilter.setAttribute("aria-expanded", "false");

    if (!isOpen) {
      menu.hidden = false;
      btn.setAttribute("aria-expanded", "true");
    }
  }

  btnChartMenu.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleDropdown(btnChartMenu, chartMenuList);
  });

  btnVaultFilter.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleDropdown(btnVaultFilter, vaultFilterMenu);
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest("#chart-dropdown")) {
      chartMenuList.hidden = true;
      btnChartMenu.setAttribute("aria-expanded", "false");
    }
    if (!e.target.closest("#vault-filter-dropdown")) {
      vaultFilterMenu.hidden = true;
      btnVaultFilter.setAttribute("aria-expanded", "false");
    }
  });

  chartMenuList.addEventListener("click", (e) => {
    const item = e.target.closest("[data-chart-view]");
    if (!item) return;
    setChartView(item.dataset.chartView);
    chartMenuList.hidden = true;
    btnChartMenu.setAttribute("aria-expanded", "false");
  });

  function setChartView(viewKey) {
    activeChartView = viewKey;
    chartMenuList.querySelectorAll("[data-chart-view]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.chartView === viewKey);
    });
    renderChart();
  }

  vaultFilterMenu.addEventListener("click", (e) => {
    const typeBtn = e.target.closest("[data-filter-type]");
    const sortBtn = e.target.closest("[data-filter-sort]");

    if (typeBtn) {
      activeFilterType = typeBtn.dataset.filterType;
      vaultFilterMenu.querySelectorAll("[data-filter-type]").forEach((b) => {
        b.classList.toggle("active", b === typeBtn);
      });
    }

    if (sortBtn) {
      activeSort = sortBtn.dataset.filterSort;
      vaultFilterMenu.querySelectorAll("[data-filter-sort]").forEach((b) => {
        b.classList.toggle("active", b === sortBtn);
      });
    }

    updateFilterBadge();
    renderShelves();
  });

  function updateFilterBadge() {
    const parts = [];
    if (activeFilterType !== "all") parts.push(AREAS[activeFilterType].short);
    if (activeSort !== "newest") {
      const sortLabels = { oldest: "Primeiros", alpha: "A–Z", hours: "+Horas", size: "Tamanho" };
      parts.push(sortLabels[activeSort]);
    }
    vaultFilterBadge.textContent = parts.length > 0 ? parts.join(" • ") : "Filtrar";
  }

  // Carrega perfil e certificados diretamente do Firestore
  try {
    const { doc, getDoc, collection, getDocs } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js");
    const { fbDb } = await initFirebaseModules();

    const userSnap = await getDoc(doc(fbDb, "users", profile.uid));
    if (userSnap.exists()) {
      const cloudProfile = userSnap.data();
      profile.course = cloudProfile.course || profile.course;
      profile.quotas = normalizeUserQuotas(cloudProfile);
      profile.termsAccepted = Boolean(cloudProfile.termsAccepted);
      if (typeof cloudProfile.termsAcceptedAt === "number") {
        profile.termsAcceptedAt = cloudProfile.termsAcceptedAt;
      }
    }

    const snap = await getDocs(collection(fbDb, "users", profile.uid, "certificates"));
    const localIds = new Set(certificates.map((c) => c.id));

    for (const docSnap of snap.docs) {
      if (!localIds.has(docSnap.id)) {
        const data = docSnap.data();
        let name = data.name;
        let fileName = data.fileName;

        // Compatibilidade de leitura para certificados antigos
        if (!name && data.cipherMeta && data.iv) {
          const legacy = await decryptLegacyMeta(profile.uid, data.cipherMeta, data.iv);
          name = legacy.name;
          fileName = legacy.fileName;
        }

        if (!isSafeDataUrl(data.fileData)) continue;

        const syncedCert = {
          id: docSnap.id,
          userId: profile.uid,
          name: String(name || "Certificado").slice(0, 160),
          fileName: String(fileName || "certificado.jpg").slice(0, 200),
          category: AREAS[normalizeAreaKey(data.category)].categoryValue,
          hours: Number(data.hours) || 0,
          fileData: data.fileData,
          createdAt: Number(data.createdAt) || Date.now()
        };
        await saveLocalCert(syncedCert);
        certificates.push(syncedCert);
      }
    }
    certificates.sort((a, b) => b.createdAt - a.createdAt);
  } catch (e) {
    console.warn("Usando cache local:", e);
  }

  // Modal de Termos Pós-Login
  const legalModal = document.getElementById("legal-modal");
  const chkAcceptTerms = document.getElementById("chk-accept-terms");
  const btnAcceptTerms = document.getElementById("btn-accept-terms");

  const termsKey = `chronos_terms_accepted_${profile.uid}`;
  const hasAcceptedTerms = Boolean(profile.termsAccepted || localStorage.getItem(termsKey) === "true");

  if (!hasAcceptedTerms && legalModal) {
    legalModal.addEventListener("cancel", (e) => e.preventDefault());
    legalModal.showModal();

    chkAcceptTerms.addEventListener("change", () => {
      btnAcceptTerms.disabled = !chkAcceptTerms.checked;
    });

    btnAcceptTerms.addEventListener("click", async () => {
      if (!chkAcceptTerms.checked) return;

      profile.termsAccepted = true;
      profile.termsAcceptedAt = Date.now();
      localStorage.setItem(termsKey, "true");
      legalModal.close();

      try {
        const { doc, setDoc } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js");
        const { fbDb } = await initFirebaseModules();
        await setDoc(doc(fbDb, "users", profile.uid), buildCleanUserPayload(profile));
      } catch (err) {
        console.warn("Erro ao registrar aceite no Firestore:", err);
      }
    });
  }

  function computeHoursByArea() {
    const totals = { complementares: 0, extensao: 0, pesquisa: 0, monitoria: 0 };
    certificates.forEach((cert) => {
      const key = normalizeAreaKey(cert.category);
      if (key in totals) totals[key] += Number(cert.hours) || 0;
    });
    return totals;
  }

  function renderChart() {
    courseTitle.textContent = profile.course || "Chronos Acadêmico";
    emailSubtitle.textContent = profile.email;

    const quotas = profile.quotas;
    const doneByArea = computeHoursByArea();

    // Legenda construída via DOM (sem innerHTML)
    chartLegend.replaceChildren();
    AREA_KEYS.forEach((key) => {
      const area = AREAS[key];
      const done = doneByArea[key];
      const goal = quotas[key];

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `legend-pill${activeChartView === key ? " active" : ""}`;
      btn.style.setProperty("--pill-color", area.color);
      btn.dataset.legendArea = key;

      const top = document.createElement("span");
      top.className = "legend-pill__top";
      const dot = document.createElement("span");
      dot.className = `dot ${area.dotClass}`;
      const label = document.createElement("span");
      label.textContent = area.short;
      top.append(dot, label);

      const val = document.createElement("span");
      val.className = "legend-pill__val";
      val.textContent = `${done}h / ${goal}h`;

      btn.append(top, val);
      chartLegend.appendChild(btn);
    });

    if (activeChartView === "all") {
      const totalQuota = getTotalQuota(quotas);
      const totalDone = AREA_KEYS.reduce((s, k) => s + doneByArea[k], 0);
      const left = Math.max(totalQuota - totalDone, 0);
      const rawPct = totalQuota > 0 ? Math.round((totalDone / totalQuota) * 100) : 0;

      chartHeading.textContent = "Visão Geral";
      chartFilterLabel.textContent = "Tudo";
      chartPercent.textContent = `${rawPct}%`;
      statDone.textContent = `${totalDone}h`;
      statLeft.textContent = `${left}h`;
      statTotal.textContent = `${totalQuota}h`;

      if (totalQuota > 0 && totalDone >= totalQuota) {
        statusBadge.textContent = "Meta Concluída!";
        statusBadge.classList.add("badge--done");
      } else {
        statusBadge.textContent = totalQuota > 0 ? `Faltam ${left}h` : "Defina as metas";
        statusBadge.classList.remove("badge--done");
      }

      const denom = Math.max(totalQuota, totalDone, 1);
      let accumulated = 0;

      AREA_KEYS.forEach((key) => {
        const seg = segEls[key];
        const hours = doneByArea[key];
        const segLen = (hours / denom) * CIRCUMFERENCE;

        seg.style.strokeLinecap = "butt";
        if (hours > 0) {
          seg.style.opacity = "1";
          seg.style.strokeDasharray = `${segLen} ${CIRCUMFERENCE}`;
          seg.style.strokeDashoffset = `${-accumulated}`;
          accumulated += segLen;
        } else {
          seg.style.opacity = "0";
          seg.style.strokeDasharray = `0 ${CIRCUMFERENCE}`;
          seg.style.strokeDashoffset = "0";
        }
      });
    } else {
      const area = AREAS[activeChartView];
      const done = doneByArea[activeChartView];
      const goal = quotas[activeChartView];
      const left = Math.max(goal - done, 0);
      const rawPct = goal > 0 ? Math.round((done / goal) * 100) : (done > 0 ? 100 : 0);
      const clampedPct = Math.min(rawPct, 100);

      chartHeading.textContent = area.label;
      chartFilterLabel.textContent = area.short;
      chartPercent.textContent = `${rawPct}%`;
      statDone.textContent = `${done}h`;
      statLeft.textContent = `${left}h`;
      statTotal.textContent = `${goal}h`;

      if (goal > 0 && done >= goal) {
        statusBadge.textContent = "Área Concluída!";
        statusBadge.classList.add("badge--done");
      } else if (goal === 0) {
        statusBadge.textContent = "Sem meta definida";
        statusBadge.classList.remove("badge--done");
      } else {
        statusBadge.textContent = `Faltam ${left}h`;
        statusBadge.classList.remove("badge--done");
      }

      AREA_KEYS.forEach((key) => {
        const seg = segEls[key];
        if (key === activeChartView && clampedPct > 0) {
          const segLen = (clampedPct / 100) * CIRCUMFERENCE;
          seg.style.opacity = "1";
          seg.style.strokeLinecap = "round";
          seg.style.strokeDashoffset = "0";
          seg.style.strokeDasharray = `${segLen} ${CIRCUMFERENCE}`;
        } else {
          seg.style.opacity = "0";
          seg.style.strokeDasharray = `0 ${CIRCUMFERENCE}`;
          seg.style.strokeDashoffset = "0";
        }
      });
    }
  }

  chartLegend.addEventListener("click", (e) => {
    const pill = e.target.closest("[data-legend-area]");
    if (!pill) return;
    const areaKey = pill.dataset.legendArea;
    setChartView(activeChartView === areaKey ? "all" : areaKey);
  });

  function sortCertificates(list) {
    const copy = [...list];
    switch (activeSort) {
      case "oldest":
        return copy.sort((a, b) => a.createdAt - b.createdAt);
      case "alpha":
        return copy.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
      case "hours":
        return copy.sort((a, b) => Number(b.hours) - Number(a.hours));
      case "size":
        return copy.sort((a, b) => estimateSizeKB(b.fileData) - estimateSizeKB(a.fileData));
      case "newest":
      default:
        return copy.sort((a, b) => b.createdAt - a.createdAt);
    }
  }

  function createIcon(className) {
    const icon = document.createElement("i");
    icon.className = className;
    return icon;
  }

  function buildCertCardElement(cert) {
    const area = AREAS[normalizeAreaKey(cert.category)];
    const sizeKB = estimateSizeKB(cert.fileData);
    const validFile = isSafeDataUrl(cert.fileData);
    const isImage = validFile && cert.fileData.startsWith("data:image/");

    const article = document.createElement("article");
    article.className = "cert-item";
    article.setAttribute("role", "listitem");

    const topWrap = document.createElement("div");

    if (isImage) {
      const img = document.createElement("img");
      img.src = cert.fileData;
      img.alt = cert.name;
      img.className = "cert-thumb";
      img.dataset.action = "preview";
      img.dataset.id = cert.id;
      topWrap.appendChild(img);
    } else {
      const pdfBox = document.createElement("div");
      pdfBox.className = "cert-thumb centered text-dim";
      pdfBox.dataset.action = "preview";
      pdfBox.dataset.id = cert.id;
      const pdfIcon = createIcon("ph ph-file-pdf");
      pdfIcon.style.fontSize = "42px";
      pdfBox.appendChild(pdfIcon);
      topWrap.appendChild(pdfBox);
    }

    const metaRow = document.createElement("div");
    metaRow.className = "cert-item__meta";
    metaRow.style.marginTop = "12px";

    const badge = document.createElement("span");
    badge.className = area.badgeClass ? `badge ${area.badgeClass}` : "badge";
    badge.textContent = area.short;

    const hoursEl = document.createElement("strong");
    hoursEl.className = "mono-text";
    hoursEl.style.color = area.color;
    hoursEl.textContent = isNonCurricular(cert.category) ? "não conta horas" : `+${Number(cert.hours)}h`;

    metaRow.append(badge, hoursEl);

    const titleEl = document.createElement("h4");
    titleEl.className = "cert-item__title";
    titleEl.textContent = cert.name;

    const subEl = document.createElement("p");
    subEl.className = "cert-item__sub";
    subEl.textContent = `${sizeKB} KB • ${new Date(cert.createdAt).toLocaleDateString("pt-BR")}`;

    topWrap.append(metaRow, titleEl, subEl);

    const actions = document.createElement("div");
    actions.className = "cert-item__actions";

    const btnPreview = document.createElement("button");
    btnPreview.type = "button";
    btnPreview.className = "btn btn--ghost";
    btnPreview.style.flex = "1";
    btnPreview.dataset.action = "preview";
    btnPreview.dataset.id = cert.id;
    const spanVer = document.createElement("span");
    spanVer.textContent = "Ver";
    btnPreview.append(createIcon("ph ph-eye"), spanVer);

    const btnDownload = document.createElement("button");
    btnDownload.type = "button";
    btnDownload.className = "btn btn--ghost";
    btnDownload.style.flex = "1";
    btnDownload.dataset.action = "download";
    btnDownload.dataset.id = cert.id;
    const spanBaixar = document.createElement("span");
    spanBaixar.textContent = "Baixar";
    btnDownload.append(createIcon("ph-bold ph-download-simple"), spanBaixar);

    const btnEdit = document.createElement("button");
    btnEdit.type = "button";
    btnEdit.className = "btn btn--icon";
    btnEdit.dataset.action = "edit";
    btnEdit.dataset.id = cert.id;
    btnEdit.title = "Editar certificado";
    btnEdit.setAttribute("aria-label", "Editar");
    btnEdit.appendChild(createIcon("ph ph-pencil-simple"));

    const btnDelete = document.createElement("button");
    btnDelete.type = "button";
    btnDelete.className = "btn btn--icon";
    btnDelete.dataset.action = "delete";
    btnDelete.dataset.id = cert.id;
    btnDelete.title = "Excluir";
    btnDelete.setAttribute("aria-label", "Excluir");
    btnDelete.appendChild(createIcon("ph ph-trash"));

    actions.append(btnPreview, btnDownload, btnEdit, btnDelete);
    article.append(topWrap, actions);
    return article;
  }

  function renderShelves() {
    vaultShelves.replaceChildren();

    const filtered = certificates.filter((c) => {
      const areaKey = normalizeAreaKey(c.category);
      const matchesType = activeFilterType === "all" || areaKey === activeFilterType;
      const matchesSearch =
        !searchQuery ||
        c.name.toLowerCase().includes(searchQuery) ||
        AREAS[areaKey].label.toLowerCase().includes(searchQuery);
      return matchesType && matchesSearch;
    });

    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "text-dim";
      empty.style.textAlign = "center";
      empty.style.padding = "36px 16px";
      empty.textContent = "Nenhum certificado encontrado para este filtro. Adicione um comprovante acima!";
      vaultShelves.appendChild(empty);
      return;
    }

    const shelvesToRender = activeFilterType === "all" ? SHELF_KEYS : [activeFilterType];

    shelvesToRender.forEach((areaKey) => {
      const items = sortCertificates(
        filtered.filter((c) => normalizeAreaKey(c.category) === areaKey)
      );
      if (items.length === 0) return;

      const area = AREAS[areaKey];
      const shelfHours = items.reduce((sum, c) => sum + Number(c.hours), 0);
      const shelfGoal = profile.quotas[areaKey] || 0;

      const section = document.createElement("div");
      section.className = "shelf-section";

      const bar = document.createElement("div");
      bar.className = "shelf-bar";
      bar.style.setProperty("--shelf-color", area.color);

      const titleWrap = document.createElement("div");
      titleWrap.className = "shelf-bar__title";
      const dot = document.createElement("span");
      dot.className = `dot ${area.dotClass}`;
      const titleText = document.createElement("span");
      titleText.textContent = area.label;
      titleWrap.append(dot, titleText);

      const metaWrap = document.createElement("div");
      metaWrap.className = "shelf-bar__meta";
      metaWrap.append(
        document.createTextNode(`${items.length} ${items.length === 1 ? "arquivo" : "arquivos"} • `)
      );
      const hoursStrong = document.createElement("strong");
      hoursStrong.style.color = area.color;
      hoursStrong.textContent = areaKey === "naocurricular" ? "fora das horas" : `${shelfHours}h / ${shelfGoal}h`;
      metaWrap.appendChild(hoursStrong);

      bar.append(titleWrap, metaWrap);

      const grid = document.createElement("div");
      grid.className = "vault-grid";
      grid.setAttribute("role", "list");
      items.forEach((cert) => grid.appendChild(buildCertCardElement(cert)));

      section.append(bar, grid);
      vaultShelves.appendChild(section);
    });
  }

  function renderUI() {
    renderChart();
    renderShelves();
  }

  renderUI();

  btnExportPdf.addEventListener("click", async () => {
    const span = btnExportPdf.querySelector("span");
    const originalText = span.textContent;
    try {
      span.textContent = "Gerando PDF...";
      await generateCompletePdfReport(profile, certificates);
    } finally {
      span.textContent = originalText;
    }
  });

  // Não curricular: horas não são exigidas (nem contadas)
  function syncHoursRequirement(categorySelect, hoursInput) {
    const nonCurricular = isNonCurricular(categorySelect.value);
    hoursInput.required = !nonCurricular;
    hoursInput.disabled = nonCurricular;
    hoursInput.placeholder = nonCurricular ? "Não conta horas" : "Ex: 10";
    if (nonCurricular) hoursInput.value = "";
  }
  const certCategorySelect = document.getElementById("cert-category");
  const certHoursInput = document.getElementById("cert-hours");
  certCategorySelect.addEventListener("change", () => syncHoursRequirement(certCategorySelect, certHoursInput));
  editCertCategory.addEventListener("change", () => syncHoursRequirement(editCertCategory, editCertHours));

  certFileInput.addEventListener("change", () => {
    const file = certFileInput.files[0];
    dropzoneText.textContent = file
      ? `Imagem pronta: ${file.name}`
      : "Toque para enviar a imagem do certificado";
  });

  // Salvar Novo Certificado
  certForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("cert-name").value.trim().slice(0, 160);
    const category = AREAS[normalizeAreaKey(document.getElementById("cert-category").value)].categoryValue;
    const nonCurricular = isNonCurricular(category);
    const hours = nonCurricular ? 0 : Number(document.getElementById("cert-hours").value);
    const file = certFileInput.files[0];

    if (!file || !name || (!nonCurricular && (hours <= 0 || hours > 1000))) return;

    try {
      btnSubmitText.textContent = "Validando e salvando...";
      const compressedDataUrl = await compressFileToDataUrl(file);
      const cleanFileName = (file.type.startsWith("image/")
        ? file.name.replace(/\.[^.]+$/, "") + ".jpg"
        : file.name
      ).slice(0, 200);

      const newCert = {
        id: crypto.randomUUID(),
        userId: profile.uid,
        name,
        category,
        hours,
        fileName: cleanFileName,
        fileData: compressedDataUrl,
        createdAt: Date.now()
      };

      const { doc, setDoc } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js");
      const { fbDb } = await initFirebaseModules();

      await setDoc(doc(fbDb, "users", profile.uid, "certificates", newCert.id), {
        name: newCert.name,
        fileName: newCert.fileName,
        fileData: newCert.fileData,
        hours: newCert.hours,
        category: newCert.category,
        createdAt: newCert.createdAt
      });

      await saveLocalCert(newCert);
      certificates = [newCert, ...certificates];
      renderUI();

      certForm.reset();
      syncHoursRequirement(certCategorySelect, certHoursInput);
      dropzoneText.textContent = "Toque para enviar a imagem do certificado";
    } catch (err) {
      alert(err.message || "Erro ao processar ou salvar o certificado.");
    } finally {
      btnSubmitText.textContent = "Salvar Certificado & Somar Horas";
    }
  });

  function clearPreviewModal() {
    previewBody.replaceChildren();
    if (currentPreviewBlobUrl) {
      URL.revokeObjectURL(currentPreviewBlobUrl);
      currentPreviewBlobUrl = null;
    }
  }

  previewModal.addEventListener("close", clearPreviewModal);
  btnClosePreview.addEventListener("click", () => previewModal.close());

  // Ações nas Prateleiras (Ver, Baixar, Editar, Excluir)
  vaultShelves.addEventListener("click", async (e) => {
    const trigger = e.target.closest("[data-action]");
    if (!trigger) return;

    const { action, id } = trigger.dataset;
    const cert = certificates.find((c) => c.id === id);
    if (!cert) return;

    if (action === "preview") {
      clearPreviewModal();
      previewTitle.textContent = isNonCurricular(cert.category) ? cert.name : `${cert.name} (+${cert.hours}h)`;

      const blobUrl = dataUrlToBlobUrl(cert.fileData);
      if (!blobUrl) {
        const msg = document.createElement("p");
        msg.className = "text-dim";
        msg.textContent = "Arquivo bloqueado pela validação de segurança.";
        previewBody.appendChild(msg);
      } else {
        currentPreviewBlobUrl = blobUrl;
        if (cert.fileData.startsWith("data:image/")) {
          const img = document.createElement("img");
          img.src = blobUrl;
          img.alt = cert.name;
          previewBody.appendChild(img);
        } else {
          const iframe = document.createElement("iframe");
          iframe.src = blobUrl;
          iframe.setAttribute("sandbox", "");
          iframe.width = "100%";
          iframe.height = "500px";
          iframe.style.border = "none";
          previewBody.appendChild(iframe);
        }
      }
      previewModal.showModal();
    }

    if (action === "download") {
      const blobUrl = dataUrlToBlobUrl(cert.fileData);
      if (!blobUrl) {
        alert("Arquivo inválido para download.");
        return;
      }
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = cert.fileName || `${cert.name}.jpg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);
    }

    if (action === "edit") {
      const area = AREAS[normalizeAreaKey(cert.category)];
      editCertId.value = cert.id;
      editCertName.value = cert.name;
      editCertCategory.value = area.categoryValue;
      editCertHours.value = cert.hours;
      syncHoursRequirement(editCertCategory, editCertHours);
      if (!isNonCurricular(cert.category)) editCertHours.value = cert.hours;
      editCertFile.value = "";
      editCertModal.showModal();
    }

    if (action === "delete") {
      await deleteLocalCert(id);
      certificates = certificates.filter((c) => c.id !== id);
      renderUI();

      try {
        const { doc, deleteDoc } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js");
        const { fbDb } = await initFirebaseModules();
        await deleteDoc(doc(fbDb, "users", profile.uid, "certificates", id));
      } catch (err) {
        console.warn("Erro ao excluir do Firestore:", err);
      }
    }
  });

  btnCloseEditCert.addEventListener("click", () => editCertModal.close());

  // Salvar Edição de Certificado
  editCertForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = editCertId.value;
    const certIndex = certificates.findIndex((c) => c.id === id);
    if (certIndex === -1) return;

    const currentCert = certificates[certIndex];
    const updatedName = editCertName.value.trim().slice(0, 160);
    const updatedCategory = AREAS[normalizeAreaKey(editCertCategory.value)].categoryValue;
    const updatedNonCurricular = isNonCurricular(updatedCategory);
    const updatedHours = updatedNonCurricular ? 0 : Number(editCertHours.value);
    const newFile = editCertFile.files[0];

    if (!updatedName || (!updatedNonCurricular && (updatedHours <= 0 || updatedHours > 1000))) return;

    try {
      btnSaveEditText.textContent = "Salvando...";

      let updatedFileData = currentCert.fileData;
      let updatedFileName = currentCert.fileName;

      if (newFile) {
        updatedFileData = await compressFileToDataUrl(newFile);
        updatedFileName = (newFile.type.startsWith("image/")
          ? newFile.name.replace(/\.[^.]+$/, "") + ".jpg"
          : newFile.name
        ).slice(0, 200);
      }

      const updatedCert = {
        ...currentCert,
        name: updatedName,
        category: updatedCategory,
        hours: updatedHours,
        fileName: updatedFileName,
        fileData: updatedFileData
      };

      const { doc, setDoc } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js");
      const { fbDb } = await initFirebaseModules();

      await setDoc(doc(fbDb, "users", profile.uid, "certificates", updatedCert.id), {
        name: updatedCert.name,
        fileName: updatedCert.fileName,
        fileData: updatedCert.fileData,
        hours: updatedCert.hours,
        category: updatedCert.category,
        createdAt: updatedCert.createdAt
      });

      await saveLocalCert(updatedCert);
      certificates[certIndex] = updatedCert;
      renderUI();
      editCertModal.close();
    } catch (err) {
      alert(err.message || "Erro ao atualizar certificado.");
    } finally {
      btnSaveEditText.textContent = "Salvar Alterações";
    }
  });

  // Configurações de Metas por Área
  btnOpenQuota.addEventListener("click", () => {
    document.getElementById("input-course").value = profile.course || "Administração - UFSJ";
    document.getElementById("quota-complementares").value = profile.quotas.complementares;
    document.getElementById("quota-extensao").value = profile.quotas.extensao;
    document.getElementById("quota-pesquisa").value = profile.quotas.pesquisa;
    document.getElementById("quota-monitoria").value = profile.quotas.monitoria;
    quotaModal.showModal();
  });

  btnCloseModal.addEventListener("click", () => quotaModal.close());

  quotaForm.addEventListener("submit", async () => {
    profile.course = document.getElementById("input-course").value.trim().slice(0, 120);
    profile.quotas = normalizeUserQuotas({
      quotas: {
        complementares: document.getElementById("quota-complementares").value,
        extensao: document.getElementById("quota-extensao").value,
        pesquisa: document.getElementById("quota-pesquisa").value,
        monitoria: document.getElementById("quota-monitoria").value
      }
    });

    renderUI();

    try {
      const { doc, setDoc } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js");
      const { fbDb } = await initFirebaseModules();
      await setDoc(doc(fbDb, "users", profile.uid), buildCleanUserPayload(profile));
    } catch (err) {
      console.warn("Erro ao salvar metas por área:", err);
    }
  });

  searchInput.addEventListener("input", (e) => {
    searchQuery = e.target.value.trim().toLowerCase();
    renderShelves();
  });

  // Logout completo: encerra sessão no Firebase Auth + limpa IndexedDB e localStorage
  btnLogout.addEventListener("click", async () => {
    try {
      const { signOut } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js");
      const { fbAuth } = await initFirebaseModules();
      await signOut(fbAuth);
    } catch (err) {
      console.warn("Aviso ao encerrar sessão:", err);
    }
    localStorage.removeItem("chronos_user");
    await clearAllLocalData();
    window.location.href = "login.html";
  });

  // ==========================================================================
  // FORMULÁRIO DE BUGS E DICAS (ABA EXCLUSIVA FAQ)
  // ==========================================================================
  const feedbackForm = document.getElementById("feedback-form");
  const btnSubmitFeedback = document.getElementById("btn-submit-feedback");
  const btnFeedbackText = document.getElementById("btn-feedback-text");
  const feedbackStatus = document.getElementById("feedback-status");

  if (feedbackForm) {
    feedbackForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const typeInput = feedbackForm.querySelector('input[name="feedback-type"]:checked');
      const type = typeInput && typeInput.value === "bug" ? "bug" : "dica";
      const area = document.getElementById("feedback-area").value.slice(0, 80);
      const message = document.getElementById("feedback-message").value.trim().slice(0, 2000);

      if (message.length < 3) return;

      try {
        btnSubmitFeedback.disabled = true;
        btnFeedbackText.textContent = "Enviando...";

        const { collection, addDoc } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js");
        const { fbDb } = await initFirebaseModules();

        await addDoc(collection(fbDb, "feedbacks"), {
          uid: profile.uid,
          email: profile.email,
          course: (profile.course || "Não informado").slice(0, 120),
          type,
          area,
          message,
          userAgent: navigator.userAgent.slice(0, 300),
          createdAt: Date.now()
        });

        feedbackStatus.textContent = "Valeu! Seu relato foi enviado com sucesso.";
        feedbackStatus.hidden = false;
        feedbackForm.reset();

        setTimeout(() => {
          feedbackStatus.hidden = true;
        }, 3000);
      } catch (err) {
        alert("Não foi possível enviar agora. Verifique se publicou as novas regras no Firestore.");
        console.error("Erro ao salvar feedback:", err);
      } finally {
        btnSubmitFeedback.disabled = false;
        btnFeedbackText.textContent = "Enviar Relato";
      }
    });
  }

  // ==========================================================================
  // PAINEL ADMIN BLINDADO (SÓ APARECE COM TOKEN VERIFICADO pedroeliasm08@gmail.com)
  // ==========================================================================
  const btnAdminPanel = document.getElementById("btn-admin-panel");
  const adminBadgeCount = document.getElementById("admin-badge-count");
  const adminModal = document.getElementById("admin-modal");
  const btnCloseAdmin = document.getElementById("btn-close-admin");
  const adminFeedbackList = document.getElementById("admin-feedback-list");

  const isUserAdmin = Boolean(
    profile.emailVerified && profile.email.trim().toLowerCase() === ADMIN_EMAIL
  );

  if (!isUserAdmin) {
    if (btnAdminPanel) btnAdminPanel.remove();
    if (adminModal) adminModal.remove();
  } else if (btnAdminPanel && adminModal) {
    btnAdminPanel.hidden = false;
    let allFeedbacks = [];
    const replyInputMap = new Map();

    async function loadAdminFeedbacks() {
      try {
        const { collection, getDocs } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js");
        const { fbDb } = await initFirebaseModules();
        const snap = await getDocs(collection(fbDb, "feedbacks"));

        allFeedbacks = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => b.createdAt - a.createdAt);

        const pendingCount = allFeedbacks.filter((f) => f.status !== "respondido").length;
        adminBadgeCount.textContent = String(pendingCount);
        renderAdminTickets();
      } catch (err) {
        console.warn("Erro ao carregar relatos do admin:", err);
      }
    }

    function renderAdminTickets() {
      adminFeedbackList.replaceChildren();
      replyInputMap.clear();

      if (allFeedbacks.length === 0) {
        const empty = document.createElement("div");
        empty.className = "text-dim";
        empty.style.textAlign = "center";
        empty.style.padding = "32px";
        empty.textContent = "Nenhum bug ou dica enviado pelos alunos até o momento.";
        adminFeedbackList.appendChild(empty);
        return;
      }

      allFeedbacks.forEach((item) => {
        const isBug = item.type === "bug";
        const isReplied = item.status === "respondido";
        const dateStr = new Date(item.createdAt).toLocaleString("pt-BR");

        const article = document.createElement("article");
        article.className = `admin-ticket${isReplied ? " admin-ticket--replied" : ""}`;

        const header = document.createElement("div");
        header.className = "admin-ticket__header";

        const leftCluster = document.createElement("div");
        leftCluster.className = "cluster";

        const typeBadge = document.createElement("span");
        typeBadge.className = isBug ? "badge badge--bug" : "badge";
        typeBadge.textContent = `${isBug ? "BUG" : "DICA"} • ${item.area || "Geral"}`;

        const emailStrong = document.createElement("strong");
        emailStrong.style.fontSize = "13px";
        emailStrong.textContent = item.email || "";

        const courseSpan = document.createElement("span");
        courseSpan.className = "text-dim";
        courseSpan.textContent = `(${item.course || "Curso não informado"})`;

        leftCluster.append(typeBadge, emailStrong, courseSpan);

        const rightCluster = document.createElement("div");
        rightCluster.className = "cluster";

        const dateTag = document.createElement("span");
        dateTag.className = "mono-tag";
        dateTag.textContent = dateStr;
        rightCluster.appendChild(dateTag);

        if (isReplied) {
          const repliedBadge = document.createElement("span");
          repliedBadge.className = "badge badge--done";
          repliedBadge.textContent = "Respondido";
          rightCluster.appendChild(repliedBadge);
        }

        header.append(leftCluster, rightCluster);

        const msgBox = document.createElement("div");
        msgBox.className = "admin-ticket__msg";
        msgBox.textContent = item.message || "";

        const replyArea = document.createElement("div");
        replyArea.className = "admin-reply-area";

        const replyLabel = document.createElement("label");
        replyLabel.className = "field__label";
        replyLabel.textContent = `Sua resposta para ${item.email || ""}:`;

        const textarea = document.createElement("textarea");
        textarea.className = "field__input field__textarea";
        textarea.rows = 2;
        textarea.placeholder = "Digite sua resposta aqui para enviar direto ao e-mail do aluno...";
        textarea.value = item.adminReply || "";
        replyInputMap.set(item.id, textarea);

        const actionsCluster = document.createElement("div");
        actionsCluster.className = "cluster";
        actionsCluster.style.justifyContent = "flex-end";
        actionsCluster.style.marginTop = "4px";

        const btnMailto = document.createElement("button");
        btnMailto.type = "button";
        btnMailto.className = "btn btn--ghost";
        btnMailto.dataset.adminAction = "mailto";
        btnMailto.dataset.id = item.id;
        const mailtoSpan = document.createElement("span");
        mailtoSpan.textContent = "App de E-mail";
        btnMailto.append(createIcon("ph ph-envelope-simple"), mailtoSpan);

        const btnGmail = document.createElement("button");
        btnGmail.type = "button";
        btnGmail.className = "btn btn--primary";
        btnGmail.dataset.adminAction = "gmail";
        btnGmail.dataset.id = item.id;
        const gmailSpan = document.createElement("span");
        gmailSpan.textContent = "Enviar pelo Gmail & Marcar Respondido";
        btnGmail.append(createIcon("ph-bold ph-paper-plane-tilt"), gmailSpan);

        const btnDel = document.createElement("button");
        btnDel.type = "button";
        btnDel.className = "btn btn--icon";
        btnDel.dataset.adminAction = "delete-ticket";
        btnDel.dataset.id = item.id;
        btnDel.title = "Excluir relato";
        btnDel.appendChild(createIcon("ph ph-trash"));

        actionsCluster.append(btnMailto, btnGmail, btnDel);
        replyArea.append(replyLabel, textarea, actionsCluster);
        article.append(header, msgBox, replyArea);
        adminFeedbackList.appendChild(article);
      });
    }

    loadAdminFeedbacks();

    btnAdminPanel.addEventListener("click", async () => {
      await loadAdminFeedbacks();
      adminModal.showModal();
    });

    btnCloseAdmin.addEventListener("click", () => adminModal.close());

    adminFeedbackList.addEventListener("click", async (e) => {
      const btn = e.target.closest("button[data-admin-action]");
      if (!btn) return;

      const { adminAction, id } = btn.dataset;
      const ticket = allFeedbacks.find((t) => t.id === id);
      if (!ticket) return;

      if (adminAction === "gmail" || adminAction === "mailto") {
        const replyInput = replyInputMap.get(id);
        const replyText = replyInput ? replyInput.value.trim().slice(0, 3000) : "";

        if (!replyText) {
          alert("Digite uma resposta no campo de texto antes de enviar o e-mail.");
          return;
        }

        const subject = encodeURIComponent(
          `[Chronos Acadêmico] Resposta sobre seu relato (${ticket.area || ticket.type.toUpperCase()})`
        );
        const body = encodeURIComponent(
          `Olá!\n\nRecebemos a sua mensagem enviada no Chronos Acadêmico:\n"${ticket.message}"\n\n` +
          `--- Resposta da Equipe Chronos ---\n${replyText}\n\n` +
          `Atenciosamente,\nPedro Elias — Chronos Acadêmico\nhttps://certificados-skylab.vercel.app/`
        );

        if (adminAction === "gmail") {
          const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(ticket.email)}&su=${subject}&body=${body}`;
          window.open(gmailUrl, "_blank", "noopener,noreferrer");
        } else {
          window.location.href = `mailto:${encodeURIComponent(ticket.email)}?subject=${subject}&body=${body}`;
        }

        try {
          const { doc, updateDoc } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js");
          const { fbDb } = await initFirebaseModules();
          await updateDoc(doc(fbDb, "feedbacks", id), {
            status: "respondido",
            adminReply: replyText,
            repliedAt: Date.now()
          });
          ticket.status = "respondido";
          ticket.adminReply = replyText;
          const pendingCount = allFeedbacks.filter((f) => f.status !== "respondido").length;
          adminBadgeCount.textContent = String(pendingCount);
          renderAdminTickets();
        } catch (err) {
          console.warn("Erro ao atualizar status do ticket:", err);
        }
      }

      if (adminAction === "delete-ticket") {
        try {
          const { doc, deleteDoc } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js");
          const { fbDb } = await initFirebaseModules();
          await deleteDoc(doc(fbDb, "feedbacks", id));
          allFeedbacks = allFeedbacks.filter((t) => t.id !== id);
          const pendingCount = allFeedbacks.filter((f) => f.status !== "respondido").length;
          adminBadgeCount.textContent = String(pendingCount);
          renderAdminTickets();
        } catch (err) {
          console.warn("Erro ao excluir ticket:", err);
        }
      }
    });
  }
}

// Registro do Service Worker (PWA)
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}