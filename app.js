/**
 * ============================================================================
 * 1. CONFIGURAÇÃO DO FIREBASE (PROJETO: certificados-8a23e)
 * ============================================================================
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

/**
 * ============================================================================
 * 2. MAPA DAS 4 ÁREAS ACADÊMICAS (CORES, LABELS E COMPATIBILIDADE)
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
  }
};

const AREA_KEYS = ["complementares", "extensao", "pesquisa", "monitoria"];

// Converte categorias antigas ("Ensino", "Estágio/Monitoria", etc.) sem perder nada
function normalizeAreaKey(categoryStr) {
  const clean = String(categoryStr || "").toLowerCase();
  if (clean.includes("extens")) return "extensao";
  if (clean.includes("pesquis")) return "pesquisa";
  if (clean.includes("monitor") || clean.includes("estág") || clean.includes("estag")) return "monitoria";
  return "complementares";
}

// Importa automaticamente a cota antiga para "complementares"
function normalizeUserQuotas(profile) {
  if (profile.quotas && typeof profile.quotas === "object") {
    return {
      complementares: Number(profile.quotas.complementares) || 0,
      extensao: Number(profile.quotas.extensao) || 0,
      pesquisa: Number(profile.quotas.pesquisa) || 0,
      monitoria: Number(profile.quotas.monitoria) || 0
    };
  }
  return {
    complementares: Number(profile.quota) || 200,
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

/**
 * ============================================================================
 * 3. COMPRESSOR AUTOMÁTICO DE IMAGEM
 * ============================================================================
 */
async function compressFileToDataUrl(file) {
  if (file.type === "application/pdf") {
    if (file.size > 700 * 1024) {
      throw new Error("Para PDFs acima de 700KB, tire um print ou foto do certificado para compressão automática.");
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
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

      resolve(canvas.toDataURL("image/jpeg", 0.78));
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
 * 4. CRIPTOGRAFIA CLIENT-SIDE (AES-GCM 256)
 * ============================================================================
 */
async function deriveUserKey(uid) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(uid + "_CHRONOS_KEY_2026"),
    { name: "PBKDF2" },
    false,
    ["deriveKey"]
  );

  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: enc.encode("chronos-academic-salt"),
      iterations: 100000,
      hash: "SHA-256"
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function encryptMeta(uid, plainObj) {
  const key = await deriveUserKey(uid);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(plainObj));
  const cipherBuffer = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);

  return {
    cipherMeta: btoa(String.fromCharCode(...new Uint8Array(cipherBuffer))),
    iv: btoa(String.fromCharCode(...iv))
  };
}

async function decryptMeta(uid, cipherMeta, ivBase64) {
  try {
    const key = await deriveUserKey(uid);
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
 * 5. CACHE LOCAL INDEXEDDB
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
    tx.oncomplete = () => resolve(cert);
    tx.onerror = () => reject(tx.error);
  });
}

async function getLocalCerts(userId) {
  const db = await openLocalDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CERTS, "readonly");
    const req = tx.objectStore(STORE_CERTS).getAll();
    req.onsuccess = () => {
      const list = (req.result || []).filter((c) => c.userId === userId);
      resolve(list.sort((a, b) => b.createdAt - a.createdAt));
    };
    req.onerror = () => reject(req.error);
  });
}

async function deleteLocalCert(id) {
  const db = await openLocalDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CERTS, "readwrite");
    tx.objectStore(STORE_CERTS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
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
  certificates.forEach((c) => {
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

  // Quadro das 4 Áreas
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
  certificates.forEach((cert, index) => {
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

  for (let i = 0; i < certificates.length; i++) {
    const cert = certificates[i];
    if (!cert.fileData || !cert.fileData.startsWith("data:image")) continue;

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
    quota: 200,
    quotas: { complementares: 200, extensao: 0, pesquisa: 0, monitoria: 0 },
    termsAccepted: false,
    updatedAt: Date.now()
  };

  if (snap.exists() && !registrationMeta) {
    const cloudData = snap.data();
    profile = { ...profile, ...cloudData, email: user.email };
    // Garante importação da cota antiga para o novo formato por áreas
    profile.quotas = normalizeUserQuotas(profile);
  } else {
    await setDoc(userRef, {
      course: profile.course,
      quota: Math.min(Math.max(getTotalQuota(profile.quotas), 10), 5000),
      quotas: profile.quotas,
      termsAccepted: Boolean(profile.termsAccepted),
      updatedAt: Date.now()
    }, { merge: true });
  }

  localStorage.setItem("chronos_user", JSON.stringify(profile));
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
    const course = document.getElementById("reg-course").value.trim();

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
  initDashboard();
}

/**
 * ============================================================================
 * 9. PAINEL PRINCIPAL (GRÁFICO MULTICORES, PRATELEIRAS, FILTROS & ADMIN)
 * ============================================================================
 */
async function initDashboard() {
  const profile = JSON.parse(localStorage.getItem("chronos_user") || "null");
  if (!profile) {
    window.location.href = "login.html";
    return;
  }

  // Importa cota antiga automaticamente para Complementares
  profile.quotas = normalizeUserQuotas(profile);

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

  // Dropdowns (Setinhas)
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

  // Modal de Edição
  const editCertModal = document.getElementById("edit-cert-modal");
  const editCertForm = document.getElementById("edit-cert-form");
  const editCertId = document.getElementById("edit-cert-id");
  const editCertName = document.getElementById("edit-cert-name");
  const editCertCategory = document.getElementById("edit-cert-category");
  const editCertHours = document.getElementById("edit-cert-hours");
  const editCertFile = document.getElementById("edit-cert-file");
  const btnCloseEditCert = document.getElementById("btn-close-edit-cert");
  const btnSaveEditText = document.getElementById("btn-save-edit-text");

  // Estado da UI
  const CIRCUMFERENCE = 2 * Math.PI * 92;
  let certificates = await getLocalCerts(profile.uid);
  let activeChartView = "all"; // 'all' | 'complementares' | 'extensao' | 'pesquisa' | 'monitoria'
  let activeFilterType = "all"; // 'all' | area key
  let activeSort = "newest"; // 'newest' | 'oldest' | 'alpha' | 'hours' | 'size'
  let searchQuery = "";

  // Controle de Abas (Painel vs FAQ)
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

  // Controle das Setinhas (Menus Suspensos)
  function toggleDropdown(btn, menu) {
    const isOpen = !menu.hidden;
    // Fecha outros menus antes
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
      localStorage.setItem("chronos_user", JSON.stringify(profile));
      legalModal.close();

      try {
        const { doc, setDoc } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js");
        const { fbDb } = await initFirebaseModules();
        await setDoc(doc(fbDb, "users", profile.uid), {
          course: profile.course || "Graduação",
          quota: Math.min(Math.max(getTotalQuota(profile.quotas), 10), 5000),
          quotas: profile.quotas,
          termsAccepted: true,
          termsAcceptedAt: profile.termsAcceptedAt,
          updatedAt: Date.now()
        }, { merge: true });
      } catch (err) {
        console.warn("Erro ao registrar aceite no Firestore:", err);
      }
    });
  }

  // Sincroniza perfil e certificados da nuvem
  try {
    const { doc, getDoc, collection, getDocs } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js");
    const { fbDb } = await initFirebaseModules();

    const userSnap = await getDoc(doc(fbDb, "users", profile.uid));
    if (userSnap.exists()) {
      const cloudProfile = userSnap.data();
      profile.course = cloudProfile.course || profile.course;
      profile.quotas = normalizeUserQuotas({ ...profile, ...cloudProfile });
      localStorage.setItem("chronos_user", JSON.stringify(profile));
    }

    const snap = await getDocs(collection(fbDb, "users", profile.uid, "certificates"));
    const localIds = new Set(certificates.map((c) => c.id));

    for (const docSnap of snap.docs) {
      if (!localIds.has(docSnap.id)) {
        const data = docSnap.data();
        const decrypted = await decryptMeta(profile.uid, data.cipherMeta, data.iv);
        const syncedCert = {
          id: docSnap.id,
          userId: profile.uid,
          name: decrypted.name,
          fileName: decrypted.fileName,
          category: data.category,
          hours: data.hours,
          fileData: data.fileData,
          createdAt: data.createdAt
        };
        await saveLocalCert(syncedCert);
        certificates.push(syncedCert);
      }
    }
    certificates.sort((a, b) => b.createdAt - a.createdAt);
  } catch (e) {
    console.warn("Usando cache local:", e);
  }

  function computeHoursByArea() {
    const totals = { complementares: 0, extensao: 0, pesquisa: 0, monitoria: 0 };
    certificates.forEach((cert) => {
      const key = normalizeAreaKey(cert.category);
      totals[key] += Number(cert.hours) || 0;
    });
    return totals;
  }

  function renderChart() {
    courseTitle.textContent = profile.course || "Chronos Acadêmico";
    emailSubtitle.textContent = profile.email;

    const quotas = profile.quotas;
    const doneByArea = computeHoursByArea();

    // Renderiza a legenda de cores com Xh/Yh (ex: 26h/150h)
    chartLegend.innerHTML = AREA_KEYS.map((key) => {
      const area = AREAS[key];
      const done = doneByArea[key];
      const goal = quotas[key];
      const isSelected = activeChartView === key;
      return `
        <button type="button" class="legend-pill ${isSelected ? "active" : ""}" style="--pill-color: ${area.color};" data-legend-area="${key}">
          <span class="legend-pill__top">
            <span class="dot ${area.dotClass}"></span>
            <span>${area.short}</span>
          </span>
          <span class="legend-pill__val">${done}h / ${goal}h</span>
        </button>
      `;
    }).join("");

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

      // Desenha os 4 segmentos coloridos em sequência sem sobreposição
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
      // Gráfico focado em apenas 1 área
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

  // Clicar na legenda colorida também alterna o gráfico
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

  function renderCertCard(cert) {
    const area = AREAS[normalizeAreaKey(cert.category)];
    const sizeKB = estimateSizeKB(cert.fileData);
    const isImage = cert.fileData && cert.fileData.startsWith("data:image");
    const thumbHtml = isImage
      ? `<img src="${cert.fileData}" alt="${escapeHtml(cert.name)}" class="cert-thumb" data-action="preview" data-id="${cert.id}" />`
      : `<div class="cert-thumb centered text-dim" data-action="preview" data-id="${cert.id}"><i class="ph ph-file-pdf" style="font-size: 42px;"></i></div>`;

    return `
      <article class="cert-item" role="listitem">
        <div>
          ${thumbHtml}
          <div class="cert-item__meta" style="margin-top: 12px;">
            <span class="badge ${area.badgeClass}">${area.short}</span>
            <strong class="mono-text" style="color: ${area.color};">+${Number(cert.hours)}h</strong>
          </div>
          <h4 class="cert-item__title">${escapeHtml(cert.name)}</h4>
          <p class="cert-item__sub">${sizeKB} KB • ${new Date(cert.createdAt).toLocaleDateString("pt-BR")}</p>
        </div>

        <div class="cert-item__actions">
          <button type="button" class="btn btn--ghost" style="flex: 1;" data-action="preview" data-id="${cert.id}">
            <i class="ph ph-eye"></i>
            <span>Ver</span>
          </button>
          <button type="button" class="btn btn--ghost" style="flex: 1;" data-action="download" data-id="${cert.id}">
            <i class="ph-bold ph-download-simple"></i>
            <span>Baixar</span>
          </button>
          <button type="button" class="btn btn--icon" data-action="edit" data-id="${cert.id}" title="Editar certificado" aria-label="Editar">
            <i class="ph ph-pencil-simple"></i>
          </button>
          <button type="button" class="btn btn--icon" data-action="delete" data-id="${cert.id}" title="Excluir" aria-label="Excluir">
            <i class="ph ph-trash"></i>
          </button>
        </div>
      </article>
    `;
  }

  function renderShelves() {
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
      vaultShelves.innerHTML = `
        <div class="text-dim" style="text-align: center; padding: 36px 16px;">
          Nenhum certificado encontrado para este filtro. Adicione um comprovante acima!
        </div>
      `;
      return;
    }

    const shelvesToRender = activeFilterType === "all" ? AREA_KEYS : [activeFilterType];

    const html = shelvesToRender
      .map((areaKey) => {
        const items = sortCertificates(
          filtered.filter((c) => normalizeAreaKey(c.category) === areaKey)
        );
        if (items.length === 0) return "";

        const area = AREAS[areaKey];
        const shelfHours = items.reduce((sum, c) => sum + Number(c.hours), 0);
        const shelfGoal = profile.quotas[areaKey] || 0;

        return `
          <div class="shelf-section">
            <div class="shelf-bar" style="--shelf-color: ${area.color};">
              <div class="shelf-bar__title">
                <span class="dot ${area.dotClass}"></span>
                <span>${area.label}</span>
              </div>
              <div class="shelf-bar__meta">
                ${items.length} ${items.length === 1 ? "arquivo" : "arquivos"} • <strong style="color: ${area.color};">${shelfHours}h / ${shelfGoal}h</strong>
              </div>
            </div>
            <div class="vault-grid" role="list">
              ${items.map(renderCertCard).join("")}
            </div>
          </div>
        `;
      })
      .filter(Boolean)
      .join("");

    vaultShelves.innerHTML = html;
  }

  function renderUI() {
    renderChart();
    renderShelves();
  }

  renderUI();

  // Exportar Relatório PDF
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

  certFileInput.addEventListener("change", () => {
    const file = certFileInput.files[0];
    dropzoneText.textContent = file
      ? `Imagem pronta: ${file.name}`
      : "Toque para enviar a imagem do certificado";
  });

  // Salvar Novo Certificado
  certForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("cert-name").value.trim();
    const category = document.getElementById("cert-category").value;
    const hours = Number(document.getElementById("cert-hours").value);
    const file = certFileInput.files[0];

    if (!file || hours <= 0) return;

    try {
      btnSubmitText.textContent = "Otimizando e salvando...";
      const compressedDataUrl = await compressFileToDataUrl(file);
      const cleanFileName = file.type.startsWith("image/")
        ? file.name.replace(/\.[^.]+$/, "") + ".jpg"
        : file.name;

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

      await saveLocalCert(newCert);
      certificates = [newCert, ...certificates];
      renderUI();

      const { doc, setDoc } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js");
      const { fbDb } = await initFirebaseModules();
      const encrypted = await encryptMeta(profile.uid, {
        name: newCert.name,
        fileName: newCert.fileName
      });

      await setDoc(doc(fbDb, "users", profile.uid, "certificates", newCert.id), {
        cipherMeta: encrypted.cipherMeta,
        iv: encrypted.iv,
        fileData: newCert.fileData,
        hours: newCert.hours,
        category: newCert.category,
        createdAt: newCert.createdAt
      });

      certForm.reset();
      dropzoneText.textContent = "Toque para enviar a imagem do certificado";
    } catch (err) {
      alert(err.message || "Erro ao processar a imagem.");
    } finally {
      btnSubmitText.textContent = "Salvar Certificado & Somar Horas";
    }
  });

  // Ações nas Prateleiras (Ver, Baixar, Editar, Excluir)
  vaultShelves.addEventListener("click", async (e) => {
    const trigger = e.target.closest("[data-action]");
    if (!trigger) return;

    const { action, id } = trigger.dataset;
    const cert = certificates.find((c) => c.id === id);
    if (!cert) return;

    if (action === "preview") {
      previewTitle.textContent = `${cert.name} (+${cert.hours}h)`;
      if (cert.fileData.startsWith("data:image")) {
        previewBody.innerHTML = `<img src="${cert.fileData}" alt="${escapeHtml(cert.name)}" />`;
      } else {
        previewBody.innerHTML = `<iframe src="${cert.fileData}" width="100%" height="500px" style="border:none;"></iframe>`;
      }
      previewModal.showModal();
    }

    if (action === "download") {
      const a = document.createElement("a");
      a.href = cert.fileData;
      a.download = cert.fileName || `${cert.name}.jpg`;
      a.click();
    }

    if (action === "edit") {
      const area = AREAS[normalizeAreaKey(cert.category)];
      editCertId.value = cert.id;
      editCertName.value = cert.name;
      editCertCategory.value = area.categoryValue;
      editCertHours.value = cert.hours;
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

  btnClosePreview.addEventListener("click", () => previewModal.close());
  btnCloseEditCert.addEventListener("click", () => editCertModal.close());

  // Salvar Edição de Certificado
  editCertForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = editCertId.value;
    const certIndex = certificates.findIndex((c) => c.id === id);
    if (certIndex === -1) return;

    const currentCert = certificates[certIndex];
    const updatedName = editCertName.value.trim();
    const updatedCategory = editCertCategory.value;
    const updatedHours = Number(editCertHours.value);
    const newFile = editCertFile.files[0];

    if (!updatedName || updatedHours <= 0) return;

    try {
      btnSaveEditText.textContent = "Salvando...";

      let updatedFileData = currentCert.fileData;
      let updatedFileName = currentCert.fileName;

      if (newFile) {
        updatedFileData = await compressFileToDataUrl(newFile);
        updatedFileName = newFile.type.startsWith("image/")
          ? newFile.name.replace(/\.[^.]+$/, "") + ".jpg"
          : newFile.name;
      }

      const updatedCert = {
        ...currentCert,
        name: updatedName,
        category: updatedCategory,
        hours: updatedHours,
        fileName: updatedFileName,
        fileData: updatedFileData
      };

      await saveLocalCert(updatedCert);
      certificates[certIndex] = updatedCert;
      renderUI();
      editCertModal.close();

      const { doc, setDoc } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js");
      const { fbDb } = await initFirebaseModules();
      const encrypted = await encryptMeta(profile.uid, {
        name: updatedCert.name,
        fileName: updatedCert.fileName
      });

      await setDoc(doc(fbDb, "users", profile.uid, "certificates", updatedCert.id), {
        cipherMeta: encrypted.cipherMeta,
        iv: encrypted.iv,
        fileData: updatedCert.fileData,
        hours: updatedCert.hours,
        category: updatedCert.category,
        createdAt: updatedCert.createdAt
      });
    } catch (err) {
      alert(err.message || "Erro ao atualizar certificado.");
    } finally {
      btnSaveEditText.textContent = "Salvar Alterações";
    }
  });

  // Configurações de Metas por Área (abaixo do gráfico)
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
    profile.course = document.getElementById("input-course").value.trim();
    profile.quotas = {
      complementares: Math.max(0, Number(document.getElementById("quota-complementares").value) || 0),
      extensao: Math.max(0, Number(document.getElementById("quota-extensao").value) || 0),
      pesquisa: Math.max(0, Number(document.getElementById("quota-pesquisa").value) || 0),
      monitoria: Math.max(0, Number(document.getElementById("quota-monitoria").value) || 0)
    };
    const totalQuota = getTotalQuota(profile.quotas);
    profile.quota = totalQuota;

    localStorage.setItem("chronos_user", JSON.stringify(profile));
    renderUI();

    try {
      const { doc, setDoc } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js");
      const { fbDb } = await initFirebaseModules();
      await setDoc(doc(fbDb, "users", profile.uid), {
        course: profile.course,
        quota: Math.min(Math.max(totalQuota, 10), 5000),
        quotas: profile.quotas,
        updatedAt: Date.now()
      }, { merge: true });
    } catch (err) {
      console.warn("Erro ao salvar metas por área:", err);
    }
  });

  searchInput.addEventListener("input", (e) => {
    searchQuery = e.target.value.trim().toLowerCase();
    renderShelves();
  });

  btnLogout.addEventListener("click", () => {
    localStorage.removeItem("chronos_user");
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
      const type = typeInput ? typeInput.value : "dica";
      const area = document.getElementById("feedback-area").value;
      const message = document.getElementById("feedback-message").value.trim();

      if (!message) return;

      try {
        btnSubmitFeedback.disabled = true;
        btnFeedbackText.textContent = "Enviando...";

        const { collection, addDoc } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js");
        const { fbDb } = await initFirebaseModules();

        await addDoc(collection(fbDb, "feedbacks"), {
          uid: profile.uid,
          email: profile.email || "anônimo",
          course: profile.course || "Não informado",
          type,
          area,
          message,
          userAgent: navigator.userAgent,
          createdAt: Date.now()
        });

        feedbackStatus.textContent = "Valeu! Seu relato foi enviado com sucesso.";
        feedbackStatus.hidden = false;
        feedbackForm.reset();

        setTimeout(() => {
          feedbackStatus.hidden = true;
        }, 3000);
      } catch (err) {
        alert("Não foi possível enviar agora. Verifique se publicou as regras no Firestore.");
        console.error("Erro ao salvar feedback:", err);
      } finally {
        btnSubmitFeedback.disabled = false;
        btnFeedbackText.textContent = "Enviar Relato";
      }
    });
  }

  // ==========================================================================
  // PAINEL ADMIN BLINDADO (EXCLUSIVO: pedroeliasm08@gmail.com)
  // ==========================================================================
  const ADMIN_EMAIL = "pedroeliasm08@gmail.com";
  const btnAdminPanel = document.getElementById("btn-admin-panel");
  const adminBadgeCount = document.getElementById("admin-badge-count");
  const adminModal = document.getElementById("admin-modal");
  const btnCloseAdmin = document.getElementById("btn-close-admin");
  const adminFeedbackList = document.getElementById("admin-feedback-list");

  const isUserAdmin = Boolean(
    profile.email && profile.email.trim().toLowerCase() === ADMIN_EMAIL
  );

  if (!isUserAdmin) {
    if (btnAdminPanel) btnAdminPanel.remove();
    if (adminModal) adminModal.remove();
  } else if (btnAdminPanel && adminModal) {
    btnAdminPanel.hidden = false;
    let allFeedbacks = [];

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
      if (allFeedbacks.length === 0) {
        adminFeedbackList.innerHTML = `
          <div class="text-dim" style="text-align: center; padding: 32px;">
            Nenhum bug ou dica enviado pelos alunos até o momento.
          </div>
        `;
        return;
      }

      adminFeedbackList.innerHTML = allFeedbacks
        .map((item) => {
          const isBug = item.type === "bug";
          const isReplied = item.status === "respondido";
          const dateStr = new Date(item.createdAt).toLocaleString("pt-BR");

          return `
            <article class="admin-ticket ${isReplied ? "admin-ticket--replied" : ""}">
              <div class="admin-ticket__header">
                <div class="cluster">
                  <span class="badge ${isBug ? "badge--bug" : ""}">
                    ${isBug ? "BUG" : "DICA"} • ${escapeHtml(item.area || "Geral")}
                  </span>
                  <strong style="font-size: 13px;">${escapeHtml(item.email)}</strong>
                  <span class="text-dim">(${escapeHtml(item.course || "Curso não informado")})</span>
                </div>
                <div class="cluster">
                  <span class="mono-tag">${dateStr}</span>
                  ${isReplied ? '<span class="badge badge--done">Respondido</span>' : ""}
                </div>
              </div>

              <div class="admin-ticket__msg">${escapeHtml(item.message)}</div>

              <div class="admin-reply-area">
                <label class="field__label">Sua resposta para ${escapeHtml(item.email)}:</label>
                <textarea
                  class="field__input field__textarea"
                  rows="2"
                  id="reply-text-${item.id}"
                  placeholder="Digite sua resposta aqui para enviar direto ao e-mail do aluno..."
                >${escapeHtml(item.adminReply || "")}</textarea>

                <div class="cluster" style="justify-content: flex-end; margin-top: 4px;">
                  <button type="button" class="btn btn--ghost" data-admin-action="mailto" data-id="${item.id}">
                    <i class="ph ph-envelope-simple"></i>
                    <span>App de E-mail</span>
                  </button>
                  <button type="button" class="btn btn--primary" data-admin-action="gmail" data-id="${item.id}">
                    <i class="ph-bold ph-paper-plane-tilt"></i>
                    <span>Enviar pelo Gmail & Marcar Respondido</span>
                  </button>
                  <button type="button" class="btn btn--icon" data-admin-action="delete-ticket" data-id="${item.id}" title="Excluir relato">
                    <i class="ph ph-trash"></i>
                  </button>
                </div>
              </div>
            </article>
          `;
        })
        .join("");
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
        const replyInput = document.getElementById(`reply-text-${id}`);
        const replyText = replyInput ? replyInput.value.trim() : "";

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

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}