// Config
const MOBILE_BREAKPOINT = 768;
const LANDSCAPE_BREAKPOINT = 1180;
const SHEET_COLLAPSED_HEIGHT = 144;
const SHEET_TOP_GAP = 80;
const DRAG_TAP_THRESHOLD = 8;
const DRAG_CLOSE_THRESHOLD = 65;
const DRAG_EXPAND_SNAP = 0.28;
const DRAG_COLLAPSE_SNAP = 0.72;
const LIST_BATCH_SIZE = 12;
const LIST_PREFETCH_DISTANCE = 380;
const MARKER_KEEP_ALL_THRESHOLD = 300;
const IS_COARSE_POINTER = window.matchMedia("(pointer: coarse)").matches;

const CATEGORY_MARKER_CONFIG = {
    "Állatkert": { symbol: "🐾", color: "#2f9e62" },
    "Kajálda": { symbol: "🍴", color: "#f97316" },
    "Múzeum": { symbol: "🏛️", color: "#8b5cf6" },
    "Séta / pihenőhely": { symbol: "🌳", color: "#0ea5a4" },
    "Túra / kirándulás": { symbol: "📍", color: "#64748b" },
    "Vár": { symbol: "♜", color: "#b7793f" },
    "Kastély / palota": { symbol: "🏰", color: "#c99c57" },
    "Kulturális": { symbol: "⛪", color: "#b68bd5" },
    "Barlang": { symbol: "🪨", color: "#7b8a9b" },
    "Különleges programok": { symbol: "🎟️", color: "#db7093" },
    "Helyi érdekesség": { symbol: "★", color: "#ec4899" }
};
// Legacy Supabase categories are normalized on read so old places remain visible
// and searchable even before the optional permanent SQL migration is executed.
const LEGACY_CATEGORY_MAP = Object.freeze({
    "Vár / kastély": "Vár",
    "Túra / kirándulóhely": "Túra / kirándulás"
});
function normalizePlaceCategories(values) {
    return [...new Set((Array.isArray(values) ? values : [])
        .map(value => LEGACY_CATEGORY_MAP[value] || value)
        .filter(Boolean))];
}
const MAIN_CATEGORIES = ["Állatkert", "Kajálda", "Múzeum", "Séta / pihenőhely", "Túra / kirándulás", "Vár", "Kastély / palota", "Kulturális", "Barlang", "Különleges programok", "Helyi érdekesség"];
const DEFAULT_MARKER_CONFIG = { symbol: "●", color: "#64748b" };
const MONTH_NAMES = [
	"Január", "Február", "Március", "Április", "Május", "Június",
	"Július", "Augusztus", "Szeptember", "Október", "November", "December"
];
const ORDINAL_NAMES = {
	"1": "első",
	"2": "második",
	"3": "harmadik",
	"4": "negyedik",
	"5": "ötödik",
	"-1": "utolsó"
};
const WEEKDAY_RULE_NAMES = {
	"0": "vasárnapján",
	"1": "hétfőjén",
	"2": "keddjén",
	"3": "szerdáján",
	"4": "csütörtökén",
	"5": "péntekén",
	"6": "szombatján"
};

// State
let places = [];
let events = [];
let monthlyEvents = [];
let upcomingEvents = [];
let allCategories = [];
let browseablePlaces = [];
let visiblePlaces = [];
let stableViewportHeight = 0;
let selectedMarkerId = null;
let activeEventId = null;
let lightboxSourceImage = null;
let detailsDragging = false;
let detailsDragStartY = 0;
let detailsDragCurrentY = 0;
let detailsDragStartProgress = 0;
let detailsDragStartedExpanded = false;
let detailsDragCaptureElement = null;
let suppressDetailsClick = false;
let detailsSheetProgress = 0;

const selectedCategories = new Set();
const selectedPriceLevels = new Set();
let freeOnly = false;

const listSelectedCategories = new Set();
const listSelectedPriceLevels = new Set();
let listFreeOnly = false;
const placeById = new Map();
const markerByPlaceId = new Map();
const visibleMarkerIds = new Set();
const categoryMarkerIconCache = new Map();
let currentListPlaces = [];
let listRenderedCount = 0;
let listBatchScheduled = false;

// Map
const map = L.map("map", {
	zoomControl: true,
	minZoom: 3,
	maxZoom: 19
}).setView([47.1625, 19.5033], 7);

const vmLightTiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
	maxZoom: 19,
	attribution: "&copy; OpenStreetMap közreműködők"
});
vmLightTiles.addTo(map);
// Dark presentation reuses existing OSM tiles; no external API key required.
window.vmSetMapTheme = function(theme) {
  document.getElementById('map')?.classList.toggle('vm-map-dark', theme === 'dark');
  document.body.classList.toggle('vm-dark-basemap', theme === 'dark');
};

const markerLayer = L.markerClusterGroup({
	showCoverageOnHover: false,
	zoomToBoundsOnClick: true,
	spiderfyOnMaxZoom: true,
	removeOutsideVisibleBounds: false,
	animate: !IS_COARSE_POINTER,
	chunkedLoading: true,
	chunkInterval: 80,
	chunkDelay: 12,
	maxClusterRadius: 55,
	iconCreateFunction(cluster) {
		const count = cluster.getChildCount();
		const size = count < 10 ? "small" : count < 100 ? "medium" : "large";

		return L.divIcon({
			className: `modern-cluster ${size}`,
			html: `<span>${count}</span>${cluster.getAllChildMarkers().some(m => m.options.vmNew) ? markerBadges(1) : ""}`,
			iconSize: [44, 44]
		});
	}
});
markerLayer.addTo(map);

const eventMarkerLayer = L.layerGroup().addTo(map);
const vmExactLayer = L.markerClusterGroup({maxClusterRadius:35,spiderfyOnMaxZoom:true,showCoverageOnHover:false}).addTo(map);
const vmExact = e => ["single","period"].includes(e.recurrenceType);
const vmToday = () => new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Budapest",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const vmDate = s => new Date(s+"T12:00:00");
const vmActive = e => vmExact(e) && e.startDate && e.endDate && e.endDate >= vmToday();
const vmRunning = e => vmActive(e) && e.startDate <= vmToday();
let vmMarkersVisible = true;
function vmRenderMarkers(){
 vmExactLayer.clearLayers(); if(!vmMarkersVisible)return;
 const grouped = new Map();
 events.filter(vmActive).forEach(e=>{const p=getPlaceById(e.placeId);if(!p)return;const k=p.latitude+","+p.longitude; if(!grouped.has(k))grouped.set(k,{p,items:[]});grouped.get(k).items.push(e);});
 grouped.forEach(({p,items})=>{const m=L.marker([p.latitude,p.longitude],{icon:L.divIcon({className:"vm-exact-marker",html:`<span class="vm-event-pin">▦${items.length>1?`<small>${items.length}</small>`:""}</span>`,iconSize:[36,36],iconAnchor:[18,36]}),zIndexOffset:500});
 m.on("click",()=>{if(items.length===1){focusEvent(items[0].id);return;}const list=document.createElement("div");items.forEach(e=>{const b=document.createElement("button");b.type="button";b.className="vm-event-choice";b.textContent=e.title;b.onclick=()=>{map.closePopup();focusEvent(e.id);};list.append(b);});m.bindPopup(list).openPopup();});vmExactLayer.addLayer(m);});
}


// Elements
const detailsPanel = document.getElementById("detailsPanel");
const detailsContent = document.getElementById("detailsContent");
const closeDetailsButton = document.getElementById("closeDetailsButton");
const detailsBackdrop = document.getElementById("detailsBackdrop");
const detailsDragZone = document.getElementById("detailsDragZone");
const detailsDragHintText = document.getElementById("detailsDragHintText");

const placeSearchInput = document.getElementById("placeSearchInput");
const placeSearchResults = document.getElementById("placeSearchResults");
const categoryFilters = document.getElementById("categoryFilters");
const listCategoryFilters = document.getElementById("listCategoryFilters");
const desktopCategoryFilters = document.getElementById("desktopCategoryFilters");
const activeFilterCount = document.getElementById("activeFilterCount");
const filterResultsCount = document.getElementById("filterResultsCount");
const activeFilterChips = document.getElementById("activeFilterChips");
const priceFilterSection = document.getElementById("priceFilterSection");
const listFilterRow = document.getElementById("listFilterRow");

const filterPanel = document.getElementById("filterPanel");
const mobileListButton = document.getElementById("mobileListButton");
const mobileMenuButton = document.getElementById("mobileMenuButton");
const mobileEventsButton = document.getElementById("mobileEventsButton");
const uiBackdrop = document.getElementById("uiBackdrop");

const listPanel = document.getElementById("listPanel");
const desktopListButton = document.getElementById("desktopListButton");
const desktopPlaceSearchInput = document.getElementById("desktopPlaceSearchInput");
const desktopPlaceSearchResults = document.getElementById("desktopPlaceSearchResults");
const desktopResultsCount = document.getElementById("desktopResultsCount");
const closeListButton = document.getElementById("closeListButton");
const listSearchInput = document.getElementById("listSearchInput");
const listSortSelect = document.getElementById("listSortSelect");
const listResultsCount = document.getElementById("listResultsCount");
const placesListView = document.getElementById("placesListView");

const desktopEventsButton = document.getElementById("desktopEventsButton");
const desktopEventsClose = document.getElementById("desktopEventsClose");
const desktopEventsPanel = document.getElementById("desktopEventsPanel");
const desktopEventsList = document.getElementById("desktopEventsList");
const desktopEventsTitle = document.getElementById("desktopEventsTitle");
const desktopEventCount = document.getElementById("desktopEventCount");
const mobileEventCount = document.getElementById("mobileEventCount");

const imageLightbox = document.getElementById("imageLightbox");
const imageLightboxImage = document.getElementById("imageLightboxImage");
const imageLightboxClose = document.getElementById("imageLightboxClose");
const appVersionElements = document.querySelectorAll(".app-version");
const mapEmptyState = document.getElementById("mapEmptyState");
const mapEmptyResetButton = document.getElementById("mapEmptyResetButton");
const loadingIndicator = document.getElementById("loadingIndicator");

const helpButton = document.getElementById("helpButton");
const onboardingOverlay = document.getElementById("onboardingOverlay");
const onboardingContent = document.getElementById("onboardingContent");
const onboardingClose = document.getElementById("onboardingClose");
const onboardingBack = document.getElementById("onboardingBack");
const onboardingNext = document.getElementById("onboardingNext");
const onboardingProgress = document.getElementById("onboardingProgress");
const onboardingPages = Array.from(document.querySelectorAll("[data-onboarding-page]"));
const appRoot = document.querySelector(".app");

const ONBOARDING_STORAGE_KEY = "vasti_onboarding_seen_v1";
let onboardingPageIndex = 0;
let onboardingSource = "first_visit";

// Helpers
function escapeHtml(value) {
	return String(value ?? "")
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#039;");
}

function clamp(value, min, max) {
	return Math.min(max, Math.max(min, value));
}

function debounce(callback, delay = 110) {
	let timeoutId = null;

	return (...args) => {
		window.clearTimeout(timeoutId);
		timeoutId = window.setTimeout(() => callback(...args), delay);
	};
}

function trackAnalyticsEvent(name, data = {}) {
	if (!window.umami?.track) {
		return;
	}

	window.umami.track(name, data);
}

function hasSeenOnboarding() {
	try {
		return window.localStorage.getItem(ONBOARDING_STORAGE_KEY) === "1";
	} catch {
		return false;
	}
}

function markOnboardingSeen() {
	try {
		window.localStorage.setItem(ONBOARDING_STORAGE_KEY, "1");
	} catch {
		// Storage may be unavailable in private/restricted contexts.
	}
}

function renderOnboardingPage(index) {
	onboardingPageIndex = clamp(index, 0, onboardingPages.length - 1);

	onboardingPages.forEach((page, pageIndex) => {
		const isActive = pageIndex === onboardingPageIndex;
		page.classList.toggle("active", isActive);
		page.setAttribute("aria-hidden", String(!isActive));
	});

	Array.from(onboardingProgress.children).forEach((dot, dotIndex) => {
		dot.classList.toggle("active", dotIndex === onboardingPageIndex);
	});

	onboardingProgress.setAttribute("aria-label", `Bemutató ${onboardingPageIndex + 1} / ${onboardingPages.length}`);
	onboardingBack.disabled = onboardingPageIndex === 0;
	onboardingBack.classList.toggle("is-hidden", onboardingPageIndex === 0);
	onboardingNext.textContent = onboardingPageIndex === onboardingPages.length - 1 ? "Térkép megnyitása" : "Tovább →";
	onboardingContent.scrollTop = 0;
}

function openOnboarding(source = "help") {
	onboardingSource = source;
	renderOnboardingPage(0);
	onboardingOverlay.classList.add("open");
	onboardingOverlay.setAttribute("aria-hidden", "false");
	document.body.classList.add("onboarding-open");
	appRoot?.setAttribute("inert", "");
	window.setTimeout(() => onboardingClose.focus(), 40);
	trackAnalyticsEvent("onboarding_open", { source });
}

function closeOnboarding({ completed = false } = {}) {
	if (!onboardingOverlay.classList.contains("open")) {
		return;
	}

	markOnboardingSeen();
	onboardingOverlay.classList.remove("open");
	onboardingOverlay.setAttribute("aria-hidden", "true");
	document.body.classList.remove("onboarding-open");
	appRoot?.removeAttribute("inert");

	trackAnalyticsEvent(completed ? "onboarding_complete" : "onboarding_close", {
		source: onboardingSource,
		page: onboardingPageIndex + 1
	});

	if (onboardingSource === "help") {
		helpButton.focus();
	}
}

function isEditableElement(element = document.activeElement) {
	return element instanceof HTMLElement && (
		element.matches("input, textarea, select") || element.isContentEditable
	);
}

// Reuse media queries rather than reading viewport dimensions during layout-sensitive work.
const mobileWidthQuery = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT}px)`);
const landscapeWidthQuery = window.matchMedia(`(max-width: ${LANDSCAPE_BREAKPOINT}px)`);
const landscapeOrientationQuery = window.matchMedia("(orientation: landscape)");
const coarsePointerQuery = window.matchMedia("(pointer: coarse)");
const compactLandscapeHeightQuery = window.matchMedia("(max-height: 500px)");

function isMobile() {
	return mobileWidthQuery.matches || isMobileLandscape();
}

function isMobileLandscape() {
	return landscapeWidthQuery.matches && landscapeOrientationQuery.matches &&
		compactLandscapeHeightQuery.matches &&
		(coarsePointerQuery.matches || mobileWidthQuery.matches);
}

function isMobilePortrait() {
	return isMobile() && !isMobileLandscape();
}

function updateVisualViewport({ force = false } = {}) {
	const viewportHeight = Math.round(window.visualViewport?.height || window.innerHeight);
	const keyboardLikelyOpen = isMobile() && isEditableElement() && stableViewportHeight > 0 &&
		viewportHeight < stableViewportHeight - 120;

	if (!force && keyboardLikelyOpen) {
		document.body.classList.add("keyboard-open");
		return;
	}

	document.body.classList.remove("keyboard-open");
	stableViewportHeight = viewportHeight;
	document.documentElement.style.setProperty("--visual-viewport-height", `${viewportHeight}px`);
}

function getStableViewportHeight() {
	return stableViewportHeight || Math.round(window.visualViewport?.height || window.innerHeight);
}

function setupScrollFade(element) {
	if (!element) {
		return;
	}

	let framePending = false;
	const update = () => {
		framePending = false;
		const hasOverflow = element.scrollHeight > element.clientHeight + 2;
		const atTop = element.scrollTop <= 2;
		const atBottom = element.scrollTop + element.clientHeight >= element.scrollHeight - 2;

		element.classList.toggle("scroll-fade-top", hasOverflow && !atTop);
		element.classList.toggle("scroll-fade-bottom", hasOverflow && !atBottom);
	};
	const scheduleUpdate = () => {
		if (framePending) {
			return;
		}

		framePending = true;
		requestAnimationFrame(update);
	};

	element.addEventListener("scroll", scheduleUpdate, { passive: true });
	new ResizeObserver(scheduleUpdate).observe(element);
	new MutationObserver(scheduleUpdate).observe(element, {
		childList: true,
		subtree: true
	});

	scheduleUpdate();
}


function getMonthName(month) {
	return MONTH_NAMES[Number(month) - 1] || "";
}

function getMonthRangeLabel(startMonth, endMonth) {
	const start = getMonthName(startMonth);
	const end = getMonthName(endMonth);
	return Number(startMonth) === Number(endMonth) ? start : `${start}–${end}`;
}

function monthRangeContains(month, startMonth, endMonth) {
	const start = Number(startMonth);
	const end = Number(endMonth || startMonth);
	if (start <= end) {
		return month >= start && month <= end;
	}
	return month >= start || month <= end;
}

function getNthWeekdayDate(year, monthIndex, ordinal, weekday) {
	const targetWeekday = Number(weekday);
	const targetOrdinal = Number(ordinal);
	if (targetOrdinal === -1) {
		const lastDay = new Date(year, monthIndex + 1, 0);
		const offset = (lastDay.getDay() - targetWeekday + 7) % 7;
		return new Date(year, monthIndex, lastDay.getDate() - offset);
	}

	const firstDay = new Date(year, monthIndex, 1);
	const offset = (targetWeekday - firstDay.getDay() + 7) % 7;
	const day = 1 + offset + ((targetOrdinal - 1) * 7);
	const result = new Date(year, monthIndex, day);
	return result.getMonth() === monthIndex ? result : null;
}

function formatOccurrenceDate(date) {
	const label = new Intl.DateTimeFormat("hu-HU", {
		month: "long",
		day: "numeric"
	}).format(date);

	return label.charAt(0).toUpperCase() + label.slice(1);
}

function startOfDay(date) {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function getDaysUntil(date, referenceDate = new Date()) {
	const millisecondsPerDay = 24 * 60 * 60 * 1000;
	return Math.round((startOfDay(date) - startOfDay(referenceDate)) / millisecondsPerDay);
}

function addDays(date, days) {
	const result = startOfDay(date);
	result.setDate(result.getDate() + days);
	return result;
}

function getMonthlyRuleLabel(ordinal, weekday) {
	return `Minden hónap ${ORDINAL_NAMES[String(ordinal)] || ""} ${WEEKDAY_RULE_NAMES[String(weekday)] || ""}`.trim();
}

function getMonthTitle(date = new Date()) {
	const month = new Intl.DateTimeFormat("hu-HU", { month: "long" }).format(date);
	return `${month.charAt(0).toUpperCase()}${month.slice(1)}i események`;
}

function getPlaceById(placeId) {
	return placeById.get(Number(placeId)) || null;
}

function getBrowseablePlaces() {
	return browseablePlaces;
}

// Version
async function loadAppVersion() {
	const { data, error } = await supabaseClient
		.from("app_settings")
		.select("changelog_version")
		.eq("id", 1)
		.single();

	if (error) {
		console.error("Verzió betöltési hiba:", error);
		return;
	}

	const version = data.changelog_version ? `v${data.changelog_version}` : "v1.5";
	appVersionElements.forEach((element) => {
		element.textContent = version;
	});
}

// A kézi kiadásnapló független az emailes verziószámtól.
let publishedChangelog = null;
const CHANGELOG_SEEN_KEY = "vasti_last_seen_changelog";
async function loadPublishedChangelog() {
 const {data,error}=await supabaseClient.from("app_settings").select("changelog_version,changelog_title,changelog_items").eq("id",1).single();
 if(error || !data?.changelog_version)return; publishedChangelog=data;
 try { if(localStorage.getItem(CHANGELOG_SEEN_KEY)!==data.changelog_version && hasSeenOnboarding()) openChangelog(); }catch{}
}
function vmRenderChangelog(target, lines) {
 target.replaceChildren(); let group=null;
 function inline(node, value) {
  const pattern=/\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  let end=0; for(const m of value.matchAll(pattern)) {node.append(document.createTextNode(value.slice(end,m.index)));const el=document.createElement(m[1]?'strong':m[2]?'em':'a');el.textContent=m[1]||m[2]||m[3];if(m[4]){el.href=m[4];el.target='_blank';el.rel='noopener noreferrer';}node.append(el);end=m.index+m[0].length;}node.append(document.createTextNode(value.slice(end)));
 }
 for(const raw of lines){const line=String(raw).trim();if(!line)continue;let tag='li',text=line,type='ul';if(/^#{1,3}\s/.test(line)){tag='h3';text=line.replace(/^#{1,3}\s+/, '');}else if(line==='---'){tag='hr';}else if(/^\d+\.\s/.test(line)){type='ol';text=line.replace(/^\d+\.\s+/, '');}else if(/^>\s/.test(line)){tag='p';text=line.replace(/^>\s+/, '');}else{text=line.replace(/^[-•]\s+/, '');}const el=document.createElement(tag);if(tag!=='hr')inline(el,text);if(tag==='li'){if(!group||group.tagName.toLowerCase()!==type){group=document.createElement(type);target.append(group);}group.append(el);}else{group=null;target.append(el);}}
}

function openChangelog() {
 const o=document.getElementById('vmNewsOverlay');
 const t=document.getElementById('vmNewsTitle');
 const list=document.getElementById('vmNewsItems');
 if(!o||!t||!list)return;
 t.textContent=publishedChangelog?(publishedChangelog.changelog_title||'Mi változott?'):'Még nincs közzétett változáslista';
 document.getElementById('vmNewsVersion').textContent=publishedChangelog?'v'+publishedChangelog.changelog_version:'';
 vmRenderChangelog(list,publishedChangelog?.changelog_items||[]); list.scrollTop=0;
 o.hidden=false; o.style.removeProperty('display');
 try{if(publishedChangelog)localStorage.setItem(CHANGELOG_SEEN_KEY,publishedChangelog.changelog_version)}catch{}
}

function formatTicketPrices(info) {
 const names={adult:"Felnőtt",student:"Diák",senior:"Nyugdíjas"};
 const lines=(info.items||[]).map(item=>`${escapeHtml(item.type==="custom"?item.label:(names[item.type]||item.type))}: ${Number(item.price).toLocaleString("hu-HU")} Ft`);
 return `<p>${lines.join("<br>")}</p>`;
}
function formatOpeningSchedule(schedule) {
 const modes={always:"0–24 órában látogatható",appointment:"Csak előzetes bejelentkezéssel látogatható",unknown:"Nincs információ a nyitvatartásról",temporary:"Átmenetileg zárva"};
 if(schedule.mode!=="schedule")return escapeHtml(modes[schedule.mode]||"Nincs információ a nyitvatartásról");
 const today=new Date();today.setHours(0,0,0,0);
 const inSeason=(date,s)=>{const mmdd=(date.getMonth()+1)*100+date.getDate();const a=Number(s.start?.replace("-","")),b=Number(s.end?.replace("-",""));const effectiveEnd=b===228 && date.getMonth()===1 && new Date(date.getFullYear(),1,29).getMonth()===1 ? 229 : b;return a<=effectiveEnd?mmdd>=a&&mmdd<=effectiveEnd:mmdd>=a||mmdd<=effectiveEnd;};
 const weekday=(date)=>(date.getDay()+6)%7;
 const seasons=schedule.seasons||[];
 const active=seasons.filter(s=>inSeason(today,s));
 const names=["Hétfő","Kedd","Szerda","Csütörtök","Péntek","Szombat","Vasárnap"];
 const rows=active.flatMap(s=>(s.days||[]).map((d,i)=>d?.open&&d?.close?`${names[i]}: ${d.open}–${d.close}`:null).filter(Boolean));
 if(active.length && rows.length){
  const seasonsHeader=active.map(s=>{
   const fullYear=s.start==="01-01"&&s.end==="12-31";
   const period=fullYear?"":`<span class="season-validity">Érvényes: ${escapeHtml(s.start||"").replace("-",".")} – ${escapeHtml(s.end||"").replace("-",".")}</span>`;
   return `<span class="season-heading">${escapeHtml(s.name||"Aktuális szezon")}</span>${period}`;
  }).join("<br>");
  return `${seasonsHeader}<br><span class="season-hours">${rows.map(escapeHtml).join("<br>")}</span>`;
 }
 for(let offset=0;offset<735;offset++){const d=new Date(today);d.setDate(today.getDate()+offset);for(const season of seasons){if(!inSeason(d,season))continue;const day=season.days?.[weekday(d)];if(!day?.open||!day?.close)continue;const date=d.toLocaleDateString("hu-HU",{year:"numeric",month:"long",day:"numeric",weekday:"long"});return `Szezonálisan zárva. Következő nyitás: ${escapeHtml(date)}, ${escapeHtml(day.open)}`;}}
 return "Szezonálisan zárva. Nincs megadott következő nyitási időpont.";
}
// Detailed fields are fetched only when a visitor opens a place.
// Cache promises as well as results so rapid repeated opens do not duplicate requests.
const placeDetailRequests = new Map();
function fetchPlaceDetails(placeId) {
	if (!placeDetailRequests.has(placeId)) {
		const request = supabaseClient.from("places")
			.select("description, ticket_info, opening_hours, opening_schedule, ticket_prices")
			.eq("id", placeId).eq("is_published", true).single()
			.then(({ data, error }) => {
				if (error) throw error;
				return data;
			})
			.catch((error) => {
				placeDetailRequests.delete(placeId); // Allow retry after transient failures.
				throw error;
			});
		placeDetailRequests.set(placeId, request);
	}
	return placeDetailRequests.get(placeId);
}

// Low-priority detail prefetch. Batch requests to avoid one HTTP call per place.
const PREFETCH_BATCH_SIZE = 8;
const PREFETCH_DELAY_MS = 1400;
const prefetchQueuedIds = new Set();
let prefetchTimer = null;
let prefetchRunning = false;

function applyPlaceDetailData(place, details) {
    place.description = details.description || "Nincs megadva leírás.";
    place.ticketInfo = details.ticket_info || "Nincs megadva jegyinformáció.";
    place.ticketPrices = details.ticket_prices || null;
    place.openingHours = details.opening_hours || "Nincs megadva nyitvatartás.";
    place.openingSchedule = details.opening_schedule || null;
}

function queuePlacePrefetch(candidates) {
    if (navigator.connection?.saveData) return;
    for (const place of candidates.slice(0, PREFETCH_BATCH_SIZE)) {
        if (place && !placeDetailRequests.has(place.id)) prefetchQueuedIds.add(place.id);
    }
    if (!prefetchTimer && prefetchQueuedIds.size) {
        prefetchTimer = window.setTimeout(() => {
            prefetchTimer = null;
            void flushPlacePrefetch();
        }, PREFETCH_DELAY_MS);
    }
}

async function flushPlacePrefetch() {
    if (prefetchRunning || !prefetchQueuedIds.size) return;
    prefetchRunning = true;
    const ids = [...prefetchQueuedIds].slice(0, PREFETCH_BATCH_SIZE);
    ids.forEach(id => prefetchQueuedIds.delete(id));
    // Mark each id in-flight so opening a place reuses the same request.
    let resolveBatch, rejectBatch;
    const batch = new Promise((resolve, reject) => {
        resolveBatch = resolve;
        rejectBatch = reject;
    });
    const owned = ids.filter(id => !placeDetailRequests.has(id));
    owned.forEach(id => {
        const promise = batch.then(rows => {
            const details = rows.find(row => Number(row.id) === id);
            if (!details) throw new Error(`Hiányzó helyadat: ${id}`);
            return details;
        }).catch(error => {
            if (placeDetailRequests.get(id) === promise) placeDetailRequests.delete(id);
            throw error;
        });
        // Avoid unhandled rejections for prefetched places never opened.
        promise.catch(() => {});
        placeDetailRequests.set(id, promise);
    });
    try {
        if (owned.length) {
            const { data, error } = await supabaseClient.from("places")
                .select("id, description, ticket_info, opening_hours, opening_schedule, ticket_prices")
                .in("id", owned).eq("is_published", true);
            if (error) throw error;
            (data || []).forEach(details => {
                const place = getPlaceById(details.id);
                if (place) applyPlaceDetailData(place, details);
            });
            resolveBatch(data || []);
        } else resolveBatch([]);
    } catch (error) {
        console.warn("Háttér-előtöltés sikertelen:", error);
        rejectBatch(error);
    } finally {
        prefetchRunning = false;
        if (prefetchQueuedIds.size && !prefetchTimer) queuePlacePrefetch([]);
    }
}

// Data
let vmStatsPlacesReady = false;
async function loadPlaces() {
	const { data, error } = await supabaseClient
		.from("places")
		.select(`
			id,
			name,
			address,
			city,
			latitude,
			longitude,
			website,
			categories,
			price_level,
			is_free,
			image_urls,
			thumbnail_url,
			first_published_at,
            last_verified_on,
            visit_duration_min,
            visit_duration_max,
			is_event_only
		`)
		.eq("is_published", true)
		.order("name", { ascending: true });

	if (error) {
		console.error("Nem sikerült betölteni a helyeket:", error);
		return;
	}

	places = (data || []).map((place) => {
		const categories = normalizePlaceCategories(place.categories);
		const imageUrls = Array.isArray(place.image_urls) ? place.image_urls : [];

		return {
			id: Number(place.id),
			name: place.name,
			address: place.address,
			city: place.city || "",
			latitude: Number(place.latitude),
			longitude: Number(place.longitude),
			website: place.website || "",
			description: "Betöltés…",
			ticketInfo: "Betöltés…",
            ticketPrices: null,
			openingHours: "Betöltés…",
            openingSchedule: null,
			categories,
			priceLevel: place.price_level || null,
			isFree: Boolean(place.is_free),
			image: imageUrls[0] || "",
			thumbnail: place.thumbnail_url || imageUrls[0] || "",
			isEventOnly: Boolean(place.is_event_only),
            createdAt: place.first_published_at || null,
            lastVerifiedOn: place.last_verified_on || null,
            visitMin: place.visit_duration_min,
            visitMax: place.visit_duration_max,
			searchText: [place.name, place.city].join(" ").toLocaleLowerCase("hu")
		};
	});

	placeById.clear();
	places.forEach((place) => placeById.set(place.id, place));
	browseablePlaces = places.filter((place) => !place.isEventOnly);
    vmStatsPlacesReady = true;
    window.dispatchEvent(new Event("vm-stats-places-ready"));
	markerLayer.options.removeOutsideVisibleBounds = browseablePlaces.length > MARKER_KEEP_ALL_THRESHOLD;

	const databaseCategories = new Set(getBrowseablePlaces().flatMap((place) => place.categories));
    allCategories = [...MAIN_CATEGORIES, ...[...databaseCategories].filter((category) => !MAIN_CATEGORIES.includes(category) && !Object.hasOwn(LEGACY_CATEGORY_MAP, category)).sort((a, b) => a.localeCompare(b, "hu"))];

	renderCategoryFilters();
	buildPlaceMarkers();
	applyFilters();
}

async function loadEvents() {
	const { data, error } = await supabaseClient
		.from("events")
		.select(`
			id,
			title,
			description,
			recurrence_type,
            start_date, end_date,
			start_month,
			end_month,
			recurrence_ordinal,
			recurrence_weekday,
			place_id,
			website,
			image_url
		`)
		.eq("is_published", true)
		.order("title", { ascending: true });

	if (error) {
		console.warn("Az események nem tölthetők be:", error.message);
		events = [];
	} else {
		events = (data || []).map((event) => ({
			id: Number(event.id),
			title: event.title,
			description: event.description || "",
			recurrenceType: event.recurrence_type || "yearly",
 startDate: event.start_date, endDate: event.end_date,
			startMonth: event.start_month ? Number(event.start_month) : null,
			endMonth: event.end_month ? Number(event.end_month) : null,
			recurrenceOrdinal: event.recurrence_ordinal ? Number(event.recurrence_ordinal) : null,
			recurrenceWeekday: event.recurrence_weekday === null || event.recurrence_weekday === undefined
				? null
				: Number(event.recurrence_weekday),
			placeId: event.place_id ? Number(event.place_id) : null,
			website: event.website || "",
			image: event.image_url || ""
		}));
	}

	monthlyEvents = getMonthlyEvents(new Date());
	renderMonthlyEvents();
 vmRenderMarkers();
}

// Filters
function renderCategoryFilters() {
	const html = allCategories
		.map((category) => {
			const config = CATEGORY_MARKER_CONFIG[category] || DEFAULT_MARKER_CONFIG;
			const label = escapeHtml(category);

			return `
				<button
					class="category-button category-icon-button"
					type="button"
					data-category-filter="${label}"
					aria-label="${label}"
					title="${label}"
				>
					<span aria-hidden="true">${config.symbol}</span><span class="vm-sheet-category-label">${label}</span>
				</button>
			`;
		})
		.join("");

	const listHtml = allCategories
		.map((category) => {
			const config = CATEGORY_MARKER_CONFIG[category] || DEFAULT_MARKER_CONFIG;
			const label = escapeHtml(category);
			const isFood = category === "Kajálda";

			return `
				<div class="list-filter-item ${isFood ? "food" : ""}">
					<button
						class="category-button category-icon-button"
						type="button"
						data-list-category-filter="${label}"
						aria-label="${label}"
						title="${label}"
					>
						<span aria-hidden="true">${config.symbol}</span><span class="vm-filter-label">${escapeHtml(label)}</span>
					</button>
					${isFood ? `
						<div class="list-price-branch" aria-label="Kajálda árkategória">
							<button type="button" data-list-price-level="cheap" aria-label="Olcsó" title="Olcsó">Olcsó</button>
							<button type="button" data-list-price-level="expensive" aria-label="Drága" title="Drága">Drága</button>
						</div>
					` : ""}
				</div>
			`;
		})
		.join("");

	const desktopHtml = allCategories
		.map((category) => {
			const config = CATEGORY_MARKER_CONFIG[category] || DEFAULT_MARKER_CONFIG;
			const label = escapeHtml(category);
			const priceDock = category === "Kajálda"
				? `
					<div id="desktopPriceDock" class="desktop-price-dock hidden">
						<button type="button" data-price-level="cheap" aria-label="Olcsó" title="Olcsó">Olcsó</button>
						<button type="button" data-price-level="expensive" aria-label="Drága" title="Drága">Drága</button>
					</div>
				`
				: "";

			return `
				<div class="desktop-filter-item ${category === "Kajálda" ? "food" : ""}">
					<button
						class="desktop-filter-button"
						type="button"
						data-category-filter="${label}"
						aria-label="${label}"
					>
						<span aria-hidden="true">${config.symbol}</span><span class="vm-filter-label">${escapeHtml(label)}</span>
					</button>
                    <span class="vm-category-tooltip" aria-hidden="true">${label}</span>
					${priceDock}
				</div>
			`;
		})
		.join("");

	categoryFilters.innerHTML = html;
	listCategoryFilters.innerHTML = `${listHtml}
		<div class="list-filter-item free">
			<button class="category-button list-free-filter" type="button" data-list-free-filter="true" aria-label="Ingyenes" title="Ingyenes">0 Ft</button>
		</div>`;
	desktopCategoryFilters.innerHTML = desktopHtml;
    updateDesktopCategoryOverflow();
	syncFilterControls();
	syncListFilterControls();
}

function updateDesktopCategoryOverflow() {
    const old = document.getElementById("vmMoreCategories");
    if (old) old.remove();
    const items = [...desktopCategoryFilters.querySelectorAll(".desktop-filter-item")];
    if (!items.length) return;
    const more = document.createElement("details");
    more.id = "vmMoreCategories";
    more.className = "vm-more-categories";
    more.innerHTML = '<summary aria-label="További kategóriák">•••</summary><div class="vm-more-category-menu"></div>';
    const menu = more.querySelector(".vm-more-category-menu");
    items.forEach((item, index) => {
        const original = item.querySelector("[data-category-filter]");
        if (!original) return;
        const clone = original.cloneNode(true);
        clone.className = "vm-more-category-button";
        clone.innerHTML = `<span class="vm-more-category-icon" aria-hidden="true">${original.querySelector('[aria-hidden="true"]')?.textContent || ""}</span><span class="vm-more-category-name">${original.dataset.categoryFilter}</span>`;
        clone.dataset.moreIndex = index;
        menu.appendChild(clone);
        item.dataset.categoryIndex = index;
    });
    desktopCategoryFilters.after(more);
}
document.addEventListener("click", (event) => {
    const menu = document.getElementById("vmMoreCategories");
    if (menu?.open && (!menu.contains(event.target) || event.target.closest("[data-category-filter]"))) menu.open = false;
});

function isFoodPlace(place) {
	return place.categories.includes("Kajálda");
}

function isMuseumPlace(place) {
	return place.categories.includes("Múzeum");
}

function computeVisiblePlaces() {
	return browseablePlaces.filter((place) => {
        if(window.vmShouldHideVisited?.(place.id))return false;
		const categoryMatches = selectedCategories.size === 0 ||
			place.categories.some((category) => selectedCategories.has(category));

		if (!categoryMatches || (freeOnly && !place.isFree)) {
			return false;
		}

		return !isFoodPlace(place) || selectedPriceLevels.size === 0 ||
			selectedPriceLevels.has(place.priceLevel);
	});
}

function getVisiblePlaces() {
	return visiblePlaces;
}

function syncFilterControls() {
	if(document.body.classList.contains("list-open") && window.matchMedia("(min-width:769px)").matches) requestAnimationFrame(()=>renderPlaceList({resetScroll:true}));
	document.querySelectorAll("[data-category-filter]").forEach((button) => {
		button.classList.toggle("active", selectedCategories.has(button.dataset.categoryFilter));
	});

	document.querySelectorAll("[data-price-level]").forEach((button) => {
		button.classList.toggle("active", selectedPriceLevels.has(button.dataset.priceLevel));
	});

	document.querySelectorAll("[data-free-filter]").forEach((button) => {
		button.classList.toggle("active", freeOnly);
	});

	const foodSelected = selectedCategories.has("Kajálda");
	priceFilterSection.classList.toggle("hidden", !foodSelected);
	document.querySelector(".desktop-price-dock")?.classList.toggle("hidden", !foodSelected);

	if (!foodSelected && selectedPriceLevels.size > 0) {
		selectedPriceLevels.clear();
		document.querySelectorAll("[data-price-level]").forEach((button) => {
			button.classList.remove("active");
		});
	}

	const filterCount = selectedCategories.size + selectedPriceLevels.size + (freeOnly ? 1 : 0);
	activeFilterCount.textContent = filterCount ? `${filterCount} aktív` : "Mind";
    mobileMenuButton.classList.toggle("vm-filter-active", filterCount > 0);
    mobileMenuButton.dataset.filterCount = String(filterCount);
    filterPanel.querySelectorAll("[data-category-filter], [data-price-level], [data-free-filter]").forEach(button => button.setAttribute("aria-pressed", String(button.classList.contains("active"))));
}

function syncListFilterControls() {
	const foodSelected = listSelectedCategories.has("Kajálda");

	if (!foodSelected && listSelectedPriceLevels.size > 0) {
		listSelectedPriceLevels.clear();
	}

	listPanel.querySelectorAll("[data-list-category-filter]").forEach((button) => {
		button.classList.toggle("active", listSelectedCategories.has(button.dataset.listCategoryFilter));
	});

	listPanel.querySelectorAll("[data-list-price-level]").forEach((button) => {
		button.classList.toggle("active", listSelectedPriceLevels.has(button.dataset.listPriceLevel));
	});

	listPanel.querySelector("[data-list-free-filter]")?.classList.toggle("active", listFreeOnly);
	listFilterRow.classList.toggle("food-active", foodSelected);
}

function getActiveFilterItems() {
	const filters = [...selectedCategories].map((category) => ({
		type: "category",
		value: category,
		label: category
	}));

	selectedPriceLevels.forEach((priceLevel) => {
		filters.push({
			type: "price",
			value: priceLevel,
			label: priceLevel === "cheap" ? "Olcsó" : "Drága"
		});
	});

	if (freeOnly) {
		filters.push({ type: "free", value: "true", label: "Ingyenes" });
	}

	return filters;
}

function renderActiveFilterChips() {
	const filters = getActiveFilterItems();
	const html = filters
		.map((filter) => `
			<button
				class="filter-chip"
				type="button"
				data-filter-chip-type="${filter.type}"
				data-filter-chip-value="${escapeHtml(filter.value)}"
			>
				<span>${escapeHtml(filter.label)}</span>
				<strong aria-hidden="true">×</strong>
			</button>
		`)
		.join("");

	activeFilterChips.innerHTML = html;
	activeFilterChips.classList.toggle("hidden", filters.length === 0);
}

function updateResultSummary() {
	const visibleCount = getVisiblePlaces().length;
	const label = `${visibleCount} hely`;

	filterResultsCount.textContent = label;
	desktopResultsCount.textContent = label;
	mapEmptyState.classList.toggle("hidden", visibleCount !== 0);
}

function applyFilters() {
	visiblePlaces = computeVisiblePlaces();
	syncFilterControls();
	renderActiveFilterChips();
	renderMarkers();
	updateResultSummary();
}

function toggleCategory(category) {
	if (selectedCategories.has(category)) {
		selectedCategories.delete(category);
	} else {
		selectedCategories.add(category);
	}

	trackAnalyticsEvent("category_filter", { category, enabled: selectedCategories.has(category) });
	applyFilters();
}

function togglePriceLevel(priceLevel) {
	if (selectedPriceLevels.has(priceLevel)) {
		selectedPriceLevels.delete(priceLevel);
	} else {
		selectedPriceLevels.add(priceLevel);
	}

	trackAnalyticsEvent("price_filter", { level: priceLevel, enabled: selectedPriceLevels.has(priceLevel) });
	applyFilters();
}

function toggleFreeOnly() {
	freeOnly = !freeOnly;
	trackAnalyticsEvent("free_filter", { enabled: freeOnly });
	applyFilters();
}

function clearActiveFilters() {
	selectedCategories.clear();
	selectedPriceLevels.clear();
	freeOnly = false;
	applyFilters();
}

function removeFilterChip(type, value) {
	if (type === "category") {
		selectedCategories.delete(value);
	} else if (type === "price") {
		selectedPriceLevels.delete(value);
	} else if (type === "free") {
		freeOnly = false;
	}

	applyFilters();
}

function toggleListCategory(category) {
	if (listSelectedCategories.has(category)) {
		listSelectedCategories.delete(category);
	} else {
		listSelectedCategories.add(category);
	}

	trackAnalyticsEvent("list_category_filter", { category, enabled: listSelectedCategories.has(category) });
	syncListFilterControls();
	renderPlaceList({ resetScroll: true });
}

function toggleListPriceLevel(priceLevel) {
	if (listSelectedPriceLevels.has(priceLevel)) {
		listSelectedPriceLevels.delete(priceLevel);
	} else {
		listSelectedPriceLevels.add(priceLevel);
	}

	trackAnalyticsEvent("list_price_filter", { level: priceLevel, enabled: listSelectedPriceLevels.has(priceLevel) });
	syncListFilterControls();
	renderPlaceList({ resetScroll: true });
}

function toggleListFreeOnly() {
	listFreeOnly = !listFreeOnly;
	trackAnalyticsEvent("list_free_filter", { enabled: listFreeOnly });
	syncListFilterControls();
	renderPlaceList({ resetScroll: true });
}

// Markers
function getCategoryMarkerIcon(place) {
	const primaryCategory = place.categories[0] || "";
	const flags = placeFlags(place);
	const cacheKey = `${primaryCategory}:${flags}`;
	if (categoryMarkerIconCache.has(cacheKey)) {
		return categoryMarkerIconCache.get(cacheKey);
	}

	const config = CATEGORY_MARKER_CONFIG[primaryCategory] || DEFAULT_MARKER_CONFIG;
	const icon = L.divIcon({
		className: "category-marker-wrapper",
		html: `
			<div class="category-marker-pin" style="--marker-color: ${config.color}">
				<span class="category-marker-symbol">${config.symbol}</span>
			</div>${markerBadges(flags)}
		`,
		iconSize: [38, 44],
		iconAnchor: [19, 42]
	});

	categoryMarkerIconCache.set(cacheKey, icon);
	return icon;
}

function getEventMarkerIcon() {
	return L.divIcon({
		className: "event-marker-wrapper",
		html: `
			<div class="event-marker-pin">
				<span>◫</span>
			</div>
		`,
		iconSize: [46, 50],
		iconAnchor: [23, 48]
	});
}

function buildPlaceMarkers() {
	markerByPlaceId.clear();

	getBrowseablePlaces().forEach((place) => {
		const marker = L.marker([place.latitude, place.longitude], {
			icon: getCategoryMarkerIcon(place),
            vmNew: Boolean(placeFlags(place) & 1),
			title: place.name,
			alt: place.name,
			riseOnHover: false
		});

		marker.on("click", () => {
			clearEventFocusMarker();
			openPlaceDetails(place.id);
		});

		markerByPlaceId.set(place.id, marker);
	});
}

function renderMarkers() {
	const visiblePlaces = getVisiblePlaces();
	const nextVisibleIds = new Set(visiblePlaces.map((place) => place.id));
	const markersToAdd = [];

	visibleMarkerIds.forEach((placeId) => {
		if (nextVisibleIds.has(placeId)) {
			return;
		}

		const marker = markerByPlaceId.get(placeId);
		if (marker) {
			markerLayer.removeLayer(marker);
		}
		visibleMarkerIds.delete(placeId);
	});

	visiblePlaces.forEach((place) => {
		if (visibleMarkerIds.has(place.id)) {
			return;
		}

		const marker = markerByPlaceId.get(place.id);
		if (marker) {
			markersToAdd.push(marker);
			visibleMarkerIds.add(place.id);
		}
	});

	if (markersToAdd.length > 0) {
		markerLayer.addLayers(markersToAdd);
	}

	const openPlaceId = Number(detailsPanel.dataset.placeId || 0);
	if (openPlaceId && !nextVisibleIds.has(openPlaceId) && !activeEventId) {
		closePlaceDetails();
	}

	requestAnimationFrame(() => setSelectedMarker(selectedMarkerId));
}

function setSelectedMarker(placeId) {
	if (selectedMarkerId) {
		const previousMarker = markerByPlaceId.get(selectedMarkerId);
		previousMarker?.getElement()?.classList.remove("is-selected");
		previousMarker?.setZIndexOffset(0);
	}

	selectedMarkerId = placeId ? Number(placeId) : null;
	if (selectedMarkerId) {
		const selectedMarker = markerByPlaceId.get(selectedMarkerId);
		selectedMarker?.getElement()?.classList.add("is-selected");
		selectedMarker?.setZIndexOffset(1200);
	}
}

function clearEventFocusMarker() {
	activeEventId = null;
	eventMarkerLayer.clearLayers();
}

function showEventFocusMarker(event, place) {
	clearEventFocusMarker();
	activeEventId = event.id;

	if (!place) {
		return;
	}

	L.marker([place.latitude, place.longitude], {
		icon: getEventMarkerIcon(),
		interactive: false,
		zIndexOffset: 1000
	}).addTo(eventMarkerLayer);
}

// Search
function normalizeSearchText(value) {
    return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("hu").trim();
}

function placeSearchRank(place, query) {
    const fields = [normalizeSearchText(place.name), normalizeSearchText(place.city)];
    if (!query) return 0;
    if (fields.some(value => value === query)) return 0;
    if (fields.some(value => value.startsWith(query))) return 1;
    if (fields.some(value => value.includes(query))) return 2;
    return Infinity;
}

function getCitySearchGroups() {
    const groups = new Map();
    for (const place of getBrowseablePlaces()) {
        const name = String(place.city || "").trim();
        const key = normalizeSearchText(name);
        if (!key || !Number.isFinite(place.latitude) || !Number.isFinite(place.longitude)) continue;
        if (!groups.has(key)) groups.set(key, { name, places: [] });
        groups.get(key).places.push(place);
    }
    return groups;
}

function renderPlaceSearchResults(input, results) {
    const searchText = normalizeSearchText(input.value);
    if (searchText.length < 2) {
        results.innerHTML = "";
        results.classList.add("hidden");
        return;
    }
    const matchingCities = [...getCitySearchGroups().entries()]
        .filter(([key]) => key.includes(searchText))
        .sort(([a, x], [b, y]) => Number(b === searchText) - Number(a === searchText) || Number(b.startsWith(searchText)) - Number(a.startsWith(searchText)) || x.name.localeCompare(y.name, "hu"))
        .slice(0, 5);
    const matchingPlaces = getBrowseablePlaces()
        .filter(place => Number.isFinite(placeSearchRank(place, searchText)))
        .sort((a, b) => placeSearchRank(a, searchText) - placeSearchRank(b, searchText) || a.name.localeCompare(b.name, "hu"))
        .slice(0, 10);
    results.classList.remove("hidden");
    if (!matchingCities.length && !matchingPlaces.length) {
        results.innerHTML = `<div class="map-search-empty">Nincs találat.</div>`;
        return;
    }
    results.innerHTML = matchingCities.map(([key, city]) => `
        <button class="map-search-result map-search-city" type="button" data-search-city="${escapeHtml(key)}">
            <strong>${escapeHtml(city.name)}</strong>
            <span>Település · ${city.places.length} hely</span>
        </button>`).join("") + matchingPlaces.map(place => `
        <button class="map-search-result" type="button" data-search-place-id="${place.id}">
            <strong>${escapeHtml(place.name)} ${getNewPlaceBadge(place)}</strong>
            <span class="vm-list-city"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg><span>${escapeHtml(place.city || place.address)}</span></span>
        </button>`).join("");
}

function selectCityFromSearch(key) {
    const city = getCitySearchGroups().get(key);
    if (!city) return;
    closePlaceDetails();
    closeTransientPanels();
    placeSearchInput.value = desktopPlaceSearchInput.value = city.name;
    for (const results of [placeSearchResults, desktopPlaceSearchResults]) {
        results.innerHTML = "";
        results.classList.add("hidden");
    }
    clearActiveFilters();
    const bounds = L.latLngBounds(city.places.map(place => [place.latitude, place.longitude]));
    map.invalidateSize();
    map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14, animate: true });
    trackAnalyticsEvent("search_city_open", { city: city.name });
}

function selectPlaceFromSearch(placeId) {
	const place = getPlaceById(placeId);
	if (!place) {
		return;
	}

	trackAnalyticsEvent("search_result_open", { category: place.categories[0] || "Hely" });

	selectedCategories.clear();
	selectedPriceLevels.clear();
	freeOnly = false;
	placeSearchInput.value = place.name;
	desktopPlaceSearchInput.value = place.name;
	placeSearchResults.innerHTML = "";
	desktopPlaceSearchResults.innerHTML = "";
	placeSearchResults.classList.add("hidden");
	desktopPlaceSearchResults.classList.add("hidden");
	applyFilters();
	focusPlace(place, true);
}

// List
function getListPlaces() {
	const desktopBrowsing = document.body.classList.contains("list-open") && window.matchMedia("(min-width:769px)").matches;
	const activeCategories=desktopBrowsing?selectedCategories:listSelectedCategories;
	const activeFree=desktopBrowsing?freeOnly:listFreeOnly;
	const activePrices=desktopBrowsing?selectedPriceLevels:listSelectedPriceLevels;
	const searchText = (desktopBrowsing?desktopPlaceSearchInput.value:listSearchInput.value).trim().toLocaleLowerCase("hu");
	const sortMode = listSortSelect.value;
	const filteredPlaces = browseablePlaces.filter((place) => {
        if(window.vmShouldHideVisited?.(place.id))return false;
		const categoryMatches = activeCategories.size === 0 ||
			place.categories.some((category) => activeCategories.has(category));

		if (!categoryMatches || (activeFree && !place.isFree)) {
			return false;
		}

		if (isFoodPlace(place) && activePrices.size > 0 &&
			!activePrices.has(place.priceLevel)) {
			return false;
		}

		return Number.isFinite(placeSearchRank(place, normalizeSearchText(searchText)));
	});

	return filteredPlaces.sort((a, b) => {
		if (sortMode === "newest") return (Date.parse(b.createdAt)||0)-(Date.parse(a.createdAt)||0) || a.name.localeCompare(b.name,"hu");
        if (sortMode === "city") {
			const cityCompare = (a.city || "").localeCompare(b.city || "", "hu");
			return cityCompare || a.name.localeCompare(b.name, "hu");
		}

		return a.name.localeCompare(b.name, "hu");
	});
}

// Independent place statuses, cached marker icons by category and bitmask.
function placeFlags(place) {
    const age = Date.now() - Date.parse(place.createdAt);
    const fresh = !place.isEventOnly && Number.isFinite(age) && age >= 0 && age < 30 * 86400000;
    return (fresh ? 1 : 0) | (window.vmOwnPlaceFlags?.(place.id) || 0);
}
function markerBadges(flags) {
    return `${flags & 1 ? '<span class="vm-marker-status vm-status-new" title="Új hely">ÚJ</span>' : ''}${flags & 2 ? '<span class="vm-marker-status vm-status-bucket" title="Bakancslistán"><svg class="vm-boot-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 3h8v8l3 3h4a3 3 0 0 1 3 3v3H3v-6l1-4V3Z M3 17h19 M8 7h4 M8 10h4 M10 13h4"/></svg></span>' : ''}${flags & 4 ? '<span class="vm-marker-status vm-status-visited" title="Bejárva">✓</span>' : ''}`;
}
function getNewPlaceBadge(place) {
    return placeFlags(place) & 1 ? '<small class="vm-new-place-badge">ÚJ</small>' : '';
}
function listStatusBadges(place) {
    const f = placeFlags(place);
    return f ? `<div class="vm-list-statuses">${getNewPlaceBadge(place)}${f & 2 ? '<small class="vm-list-bucket"><svg class="vm-boot-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 3h8v8l3 3h4a3 3 0 0 1 3 3v3H3v-6l1-4V3Z M3 17h19 M8 7h4 M8 10h4 M10 13h4"/></svg> Bakancslistán</small>' : ''}${f & 4 ? '<small class="vm-list-visited">✓ Bejárva</small>' : ''}</div>` : '';
}
function refreshStatusMarkers() {
    let changed = false;
    for (const [id, marker] of markerByPlaceId) {
        const place = placeById.get(id);
        if (!place) continue;
        const icon = getCategoryMarkerIcon(place);
        const fresh = Boolean(placeFlags(place) & 1);
        if (marker.options.vmNew !== fresh) changed = true;
        marker.options.vmNew = fresh;
        if (marker.options.icon !== icon) marker.setIcon(icon);
    }
    if (changed) markerLayer.refreshClusters();
}
setInterval(() => { refreshStatusMarkers(); applyFilters(); renderPlaceList(); }, 60000);

let vmReviewSummaries=new Map();
let vmReviewSummaryRequest=0;
function vmListReviewText(id){const r=vmReviewSummaries.get(Number(id));return r?`★ ${Number(r.average).toLocaleString('hu-HU',{minimumFractionDigits:1,maximumFractionDigits:1})} (${Number(r.count)})`:'';}
window.vmLoadReviewSummaries=async()=>{const token=++vmReviewSummaryRequest;const {data,error}=await supabaseClient.rpc('vasti_review_summaries');if(error||token!==vmReviewSummaryRequest)return;vmReviewSummaries=new Map((data||[]).map(r=>[Number(r.place_id),r]));placesListView.querySelectorAll('[data-list-review]').forEach(el=>{el.textContent=vmListReviewText(el.dataset.listReview);el.hidden=!el.textContent;});};
function getListPlaceCardHtml(place) {
	const category = place.categories[0] || "Hely";
	const image = place.thumbnail
		? `<img src="${escapeHtml(place.thumbnail)}" alt="" loading="lazy" decoding="async" fetchpriority="low">`
		: `<div class="list-place-placeholder">${escapeHtml((CATEGORY_MARKER_CONFIG[category] || DEFAULT_MARKER_CONFIG).symbol)}</div>`;
	const freeBadge = place.isFree ? `<span class="list-free-badge">Ingyenes</span>` : "";

	return `
		<button class="list-place-card" type="button" data-list-place-id="${place.id}">
			<div class="list-place-image">${image}</div>
			<div class="list-place-copy">
				<strong>${escapeHtml(place.name)}</strong>
				<div class="vm-list-location-row"><span class="vm-list-city"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg><span>${escapeHtml(place.city || place.address)}</span></span>
                <span class="vm-list-review" data-list-review="${Number(place.id)}" ${vmListReviewText(place.id)?"":"hidden"}>${vmListReviewText(place.id)}</span></div>
                ${listStatusBadges(place)}
				<div class="list-place-meta">
					<small class="vm-list-category"><span aria-hidden="true">${escapeHtml((CATEGORY_MARKER_CONFIG[category] || DEFAULT_MARKER_CONFIG).symbol)}</span> ${escapeHtml(category)}</small>
					${freeBadge}
				</div>
			</div>
			<span class="list-place-arrow">›</span>
		</button>
	`;
}

function appendNextListBatch() {
	if (listRenderedCount >= currentListPlaces.length) {
		return;
	}

	const nextIndex = Math.min(listRenderedCount + LIST_BATCH_SIZE, currentListPlaces.length);
	const html = currentListPlaces
		.slice(listRenderedCount, nextIndex)
		.map(getListPlaceCardHtml)
		.join("");

	placesListView.insertAdjacentHTML("beforeend", html);
	listRenderedCount = nextIndex;
}

function ensureListViewportFilled() {
	if (listRenderedCount >= currentListPlaces.length) {
		return;
	}

	if (placesListView.scrollHeight <= placesListView.clientHeight + LIST_PREFETCH_DISTANCE) {
		appendNextListBatch();
		requestAnimationFrame(ensureListViewportFilled);
	}
}

function renderPlaceList({ resetScroll = false } = {}) {
	currentListPlaces = getListPlaces();
	// A listához nincs szükség részletes helyadatokra; ne előtöltsük őket.
	listRenderedCount = 0;
	listResultsCount.textContent = `${currentListPlaces.length} találat`;
    vmSyncListSheet();

	if (resetScroll) {
		placesListView.scrollTop = 0;
	}

	if (currentListPlaces.length === 0) {
		placesListView.innerHTML = `
			<div class="panel-empty-state">
				<strong>Nincs találat.</strong>
				<span>Módosítsd a keresést vagy a szűrőket.</span>
			</div>
		`;
		return;
	}

	placesListView.innerHTML = "";
	appendNextListBatch();
	requestAnimationFrame(ensureListViewportFilled);
}

function handleListScrollPerformance() {
	if (listRenderedCount >= currentListPlaces.length) {
		return;
	}

	const remaining = placesListView.scrollHeight - placesListView.scrollTop - placesListView.clientHeight;
	if (remaining <= LIST_PREFETCH_DISTANCE && !listBatchScheduled) {
        listBatchScheduled=true; requestAnimationFrame(()=>{listBatchScheduled=false;appendNextListBatch();});
	}
}

function setListOpen(isOpen) {
	listPanel.classList.toggle("open", isOpen);
	listPanel.setAttribute("aria-hidden", String(!isOpen));
	desktopListButton.classList.toggle("active", isOpen);
	desktopListButton.setAttribute("aria-expanded", String(isOpen));
	desktopListButton.querySelector(".vm-list-button-text").textContent=isOpen?"Térkép":"Lista";
	desktopListButton.querySelector("span[aria-hidden]").textContent=isOpen?"▤":"☷";
	mobileListButton.classList.toggle("active", isOpen);
	mobileListButton.setAttribute("aria-expanded", String(isOpen));
	document.body.classList.toggle("list-open", isOpen);

	if (isOpen) {
		trackAnalyticsEvent("list_open");
        window.vmLoadReviewSummaries();
		setMobileMenuOpen(false);
		setDesktopEventsOpen(false);
		if (isMobile()) {
			closePlaceDetails();
		}
		if(window.matchMedia("(min-width:769px)").matches){listSearchInput.value=desktopPlaceSearchInput.value;}
		renderPlaceList({ resetScroll: true });
	}

	updateUiBackdrop();
}

// Events
function getMonthlyEvents(referenceDate) {
	const year = referenceDate.getFullYear();
	const monthIndex = referenceDate.getMonth();
	const monthNumber = monthIndex + 1;
	const today = startOfDay(referenceDate);
	const occurrences = [];

	events.forEach((event) => {
 if(vmExact(event)){const month= `${year}-${String(monthNumber).padStart(2,"0")}`;if(vmActive(event)&&event.startDate.slice(0,7)<=month&&event.endDate.slice(0,7)>=month)occurrences.push({...event,occurrenceDate:vmDate(event.startDate),sortDay:vmDate(event.startDate).getDate()});return;}
		if (event.recurrenceType === "monthly_rule") {
			const occurrenceDate = getNthWeekdayDate(
				year,
				monthIndex,
				event.recurrenceOrdinal,
				event.recurrenceWeekday
			);
			if (!occurrenceDate || startOfDay(occurrenceDate) < today) {
				return;
			}

			occurrences.push({
				...event,
				occurrenceDate,
				sortDay: occurrenceDate.getDate()
			});
			return;
		}

		if (!event.startMonth || !monthRangeContains(monthNumber, event.startMonth, event.endMonth)) {
			return;
		}

		occurrences.push({
			...event,
			occurrenceDate: null,
			sortDay: 0
		});
	});

	return occurrences.sort((a, b) => {
		if (a.recurrenceType !== b.recurrenceType) {
			return a.recurrenceType === "yearly" ? -1 : 1;
		}
		return a.sortDay - b.sortDay || a.title.localeCompare(b.title, "hu");
	});
}

function getUpcomingRecurringEvents(referenceDate = new Date(), daysAhead = 5) {
	const today = startOfDay(referenceDate);
	const lastDay = addDays(today, daysAhead);
	const upcoming = [];

	events.forEach((event) => {
		if (event.recurrenceType !== "monthly_rule") {
			return;
		}

		for (let monthOffset = 0; monthOffset <= 1; monthOffset += 1) {
			const monthAnchor = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);
			const occurrenceDate = getNthWeekdayDate(
				monthAnchor.getFullYear(),
				monthAnchor.getMonth(),
				event.recurrenceOrdinal,
				event.recurrenceWeekday
			);

			if (!occurrenceDate) {
				continue;
			}

			const occurrenceDay = startOfDay(occurrenceDate);
			if (occurrenceDay < today || occurrenceDay > lastDay) {
				continue;
			}

			upcoming.push({
				...event,
				occurrenceDate,
				sortDay: occurrenceDate.getDate(),
				isUpcoming: true
			});
		}
	});

	return upcoming.sort((a, b) => a.occurrenceDate - b.occurrenceDate || a.title.localeCompare(b.title, "hu"));
}

function hasPastMonthlyOccurrences(referenceDate = new Date()) {
	const year = referenceDate.getFullYear();
	const monthIndex = referenceDate.getMonth();
	const today = startOfDay(referenceDate);

	return events.some((event) => {
		if (event.recurrenceType !== "monthly_rule") {
			return false;
		}

		const occurrenceDate = getNthWeekdayDate(
			year,
			monthIndex,
			event.recurrenceOrdinal,
			event.recurrenceWeekday
		);
		return occurrenceDate && startOfDay(occurrenceDate) < today;
	});
}

function getEventDateLabel(event) {
 if(vmExact(event)){const f=d=>new Intl.DateTimeFormat("hu-HU",{year:"numeric",month:"short",day:"numeric"}).format(vmDate(d));return f(event.startDate)+(event.startDate!==event.endDate?" – "+f(event.endDate):"");}
	if (event.recurrenceType === "monthly_rule" && event.occurrenceDate) {
		return formatOccurrenceDate(event.occurrenceDate);
	}
	return getMonthRangeLabel(event.startMonth, event.endMonth || event.startMonth);
}

function getEventRecurrenceLabel(event) {
 if(vmExact(event))return event.recurrenceType==="single"?"Egynapos":"Időszakos";
	return event.recurrenceType === "monthly_rule" ? "Havi szabály" : "Évente";
}

function getEventRuleText(event) {
	if (event.recurrenceType !== "monthly_rule") {
		return "";
	}
	return getMonthlyRuleLabel(event.recurrenceOrdinal, event.recurrenceWeekday);
}

function getEventTimingBadge(event) {
	if (event.recurrenceType !== "monthly_rule" || !event.occurrenceDate) {
		return "";
	}

	const daysUntil = getDaysUntil(event.occurrenceDate);
	if (daysUntil === 0) {
		return `<span class="event-timing-badge today">Ma</span>`;
	}
	if (daysUntil === 1) {
		return `<span class="event-timing-badge soon">Holnap</span>`;
	}
	if (daysUntil <= 5) {
		return `<span class="event-timing-badge soon">Hamarosan</span>`;
	}
	return "";
}

function getEventDateBadge(event) {
 if(vmExact(event))return `<div class="event-date-badge vm-exact-badge"><strong>${vmDate(event.startDate).getDate()}</strong><span>${new Intl.DateTimeFormat("hu-HU",{month:"short"}).format(vmDate(event.startDate))}</span></div>`;
	if (event.recurrenceType === "monthly_rule" && event.occurrenceDate) {
		return `
			<div class="event-date-badge monthly">
				<strong>${event.occurrenceDate.getDate()}</strong>
				<span>${new Intl.DateTimeFormat("hu-HU", { month: "short" }).format(event.occurrenceDate)}</span>
			</div>
		`;
	}

	const monthLabel = getMonthName(event.startMonth).slice(0, 3).toUpperCase();
	return `
		<div class="event-date-badge annual">
			<strong>${escapeHtml(monthLabel)}</strong>
			<span>ÉVENTE</span>
		</div>
	`;
}

function getEventCardHtml(event) {
	const place = getPlaceById(event.placeId);
	const placeLabel = place ? place.name : "Helyszín nélkül";
	const description = event.description ? `<p>${escapeHtml(event.description)}</p>` : "";
	const ruleText = getEventRuleText(event);
	const ruleHtml = ruleText ? `<span class="event-rule-text">${escapeHtml(ruleText)}</span>` : "";
	const locationHint = place
		? `<span class="event-place">📍 ${escapeHtml(placeLabel)}</span>`
		: `<span class="event-place muted">Nincs térképes hely kapcsolva</span>`;
	const timingBadge = getEventTimingBadge(event);
	const typeClass = vmExact(event)?"vm-exact":event.recurrenceType === "monthly_rule" ? "monthly" : "annual";

	return `
		<article class="event-card ${typeClass}">
			<button class="event-card-main" type="button" data-event-focus-id="${event.id}">
				${getEventDateBadge(event)}
				<div class="event-card-copy">
					<div class="event-card-meta">
						<span>${escapeHtml(getEventDateLabel(event))}</span>
						<span class="event-repeat-badge">${getEventRecurrenceLabel(event)}</span>
						${timingBadge}
					</div>
					<h4>${escapeHtml(event.title)}</h4>
					${ruleHtml}
					${locationHint}
				</div>
			</button>
			
		</article>
	`;
}

const vmGroupState = new Map();
function renderEventSection(title, subtitle, items, type){if(!items.length)return "";const open=vmGroupState.get(type)??["upcoming","running"].includes(type);return `<details class="event-group ${type}" data-vm-group="${type}" ${open?"open":""}><summary class="event-group-heading"><span class="event-group-kicker">${title}</span><span class="event-group-count">${items.length}</span></summary><div class="event-group-list">${items.map(getEventCardHtml).join("")}</div></details>`;}
function getEventDisplayGroups(referenceDate=new Date()){
 const running=monthlyEvents.filter(vmRunning);
 const exactSoon=events.filter(e=>vmActive(e)&&!vmRunning(e)&&getDaysUntil(vmDate(e.startDate),referenceDate)<=5).map(e=>({...e,occurrenceDate:vmDate(e.startDate)}));
 upcomingEvents=[...getUpcomingRecurringEvents(referenceDate,5),...exactSoon].sort((a,b)=>a.occurrenceDate-b.occurrenceDate);
 const ids=new Set([...upcomingEvents,...running].map(e=>e.id));
 return {upcomingEvents,running,exact:monthlyEvents.filter(e=>vmExact(e)&&!ids.has(e.id)).sort((a,b)=>a.startDate.localeCompare(b.startDate)),annualEvents:monthlyEvents.filter(e=>e.recurrenceType==="yearly"),recurringEvents:monthlyEvents.filter(e=>e.recurrenceType==="monthly_rule"&&!ids.has(e.id))};
}
function renderMonthlyEvents(){
 const groups=getEventDisplayGroups();const count=Object.values(groups).reduce((n,a)=>n+a.length,0);desktopEventsTitle.textContent=getMonthTitle();desktopEventCount.textContent=count;mobileEventCount.textContent=count;
 const scroll=desktopEventsList.scrollTop;
 desktopEventsList.querySelectorAll("details[data-vm-group]").forEach(d=>vmGroupState.set(d.dataset.vmGroup,d.open));
 desktopEventsList.innerHTML=`<label class="vm-event-filter"><input type="checkbox" ${vmMarkersVisible?"checked":""}> Eseménymarkerek a térképen</label>`+[renderEventSection("Hamarosan","",groups.upcomingEvents,"upcoming"),renderEventSection("Jelenleg zajlik","",groups.running,"running"),renderEventSection("Egyszeri és időszakos","",groups.exact,"exact"),renderEventSection("Éves programok","",groups.annualEvents,"annual"),renderEventSection("Havonta ismétlődő","",groups.recurringEvents,"monthly")].join("")+(count?"":'<div class="panel-empty-state small">Nincs további esemény ebben a hónapban.</div>');
 desktopEventsList.querySelector(".vm-event-filter input").addEventListener("change",e=>{vmMarkersVisible=e.target.checked;vmRenderMarkers();});desktopEventsList.scrollTop=scroll;
}
let vmLastDay=vmToday();setInterval(()=>{const day=vmToday();if(day!==vmLastDay){vmLastDay=day;monthlyEvents=getMonthlyEvents(vmDate(day));renderMonthlyEvents();vmRenderMarkers();if(activeEventId&&!events.some(e=>e.id===activeEventId&&(!vmExact(e)||vmActive(e))))clearEventFocusMarker();}},15000);
function getEventDetailsDateHtml(event) {
 if(vmExact(event))return `<p>${escapeHtml(getEventDateLabel(event))}</p>`;
	if (event.recurrenceType === "monthly_rule") {
		const rule = getMonthlyRuleLabel(event.recurrenceOrdinal, event.recurrenceWeekday);
		const occurrence = event.occurrenceDate ? formatOccurrenceDate(event.occurrenceDate) : "";
		return `
			<p>${escapeHtml(rule)}</p>
			${occurrence ? `<span class="event-detail-occurrence">Ebben a hónapban: ${escapeHtml(occurrence)}</span>` : ""}
		`;
	}

	return `<p>${escapeHtml(getMonthRangeLabel(event.startMonth, event.endMonth || event.startMonth))}</p>`;
}

function openEventDetails(event, place = null) {
	if (!event) {
		return;
	}

	trackAnalyticsEvent("event_open", { recurrence: event.recurrenceType || "unknown" });

	setSelectedMarker(null);
	setMobileMenuOpen(false);
	setDesktopEventsOpen(false);

	detailsPanel.dataset.placeId = "";
	detailsPanel.dataset.eventId = String(event.id);
	detailsPanel.classList.add("open");
	detailsPanel.setAttribute("aria-hidden", "false");
	document.body.classList.add("details-open");

	if (isMobilePortrait()) {
		detailsPanel.classList.remove("expanded", "vm-sheet-middle");
		detailsSheetProgress = 0;
		detailsBackdrop.classList.remove("open");
		detailsBackdrop.setAttribute("aria-hidden", "true");
	}

	const eventImage = event.image
		? `<img class="place-image event-detail-image" src="${escapeHtml(event.image)}" alt="${escapeHtml(event.title)}" loading="lazy" decoding="async">`
		: "";
	const summaryClass = event.image ? "has-image" : "no-image";
	const cityLabel = place?.city || "Esemény";
	const placeHtml = place
		? `
			<section class="info-block">
				<h3>Helyszín</h3>
				<p><strong>${escapeHtml(place.name)}</strong><br>${escapeHtml(place.address || place.city || "")}</p>
			</section>
		`
		: `
			<section class="info-block">
				<h3>Helyszín</h3>
				<p>Nincs térképes hely kapcsolva ehhez az eseményhez.</p>
			</section>
		`;
	const descriptionHtml = event.description
		? `
			<section class="info-block">
				<h3>Leírás</h3>
				<p>${escapeHtml(event.description)}</p>
			</section>
		`
		: "";
	const websiteHtml = event.website
		? `
			<section class="info-block">
				<h3>Weboldal</h3>
				<a class="website-link" href="${escapeHtml(event.website)}" target="_blank" rel="noopener noreferrer">Esemény weboldala ↗</a>
			</section>
		`
		: "";

	detailsContent.innerHTML = `
		<div class="details-summary event-details-summary ${summaryClass}">
			${eventImage}
			<div class="details-summary-text">
				<span class="details-city">${escapeHtml(cityLabel)}</span>
				<h2>${escapeHtml(event.title)}</h2>
				<div class="category-list">
					<span class="category-tag event-tag">Esemény</span>
					<span class="category-tag">${escapeHtml(getEventDateLabel(event))}</span>
				</div>
			</div>
		</div>

		<div class="details-full-content event-details-content">
			<section class="info-block">
				<h3>Időpont</h3>
				${getEventDetailsDateHtml(event)}
			</section>
			${placeHtml}
			${descriptionHtml}
			${websiteHtml}
		</div>
	`;

	if (!place) {
		return;
	}

	map.setView([place.latitude, place.longitude], Math.max(map.getZoom(), 15), { animate: true });
}

function focusEvent(eventId) {
	const event = [...upcomingEvents, ...monthlyEvents, ...events.filter(vmActive)].find((item) => item.id === Number(eventId));
	if (!event) {
		return;
	}

	const place = getPlaceById(event.placeId);
	setMobileMenuOpen(false);
	setListOpen(false);
	setDesktopEventsOpen(false);
	if(vmExact(event))clearEventFocusMarker();else showEventFocusMarker(event, place);
	openEventDetails(event, place);
}

function setDesktopEventsOpen(isOpen) {
	desktopEventsPanel.classList.toggle("open", isOpen);
	desktopEventsPanel.setAttribute("aria-hidden", String(!isOpen));
	desktopEventsButton.classList.toggle("active", isOpen);
	desktopEventsButton.setAttribute("aria-expanded", String(isOpen));
	mobileEventsButton.classList.toggle("active", isOpen);
	mobileEventsButton.setAttribute("aria-expanded", String(isOpen));
	document.body.classList.toggle("events-open", isOpen);

	if (isOpen) {
		trackAnalyticsEvent("events_open");
		setMobileMenuOpen(false);
		setListOpen(false);
		closePlaceDetails();
	}

	updateUiBackdrop();
}

// Panels
function vmListSheetActive() {
 return matchMedia('(max-width:768px) and (orientation:portrait)').matches && listPanel.classList.contains('open') && filterPanel.classList.contains('mobile-open');
}
function vmSyncListSheet() {
 const active=vmListSheetActive();
 const count=listSelectedCategories.size+listSelectedPriceLevels.size+(listFreeOnly?1:0);
 const button=document.getElementById('vmListSheetButton');
 if(button){button.textContent=count?`Szűrők (${count})`:'Szűrők';button.setAttribute('aria-expanded',String(active));}
 if(!active)return;
 filterPanel.querySelectorAll('[data-category-filter],[data-price-level],[data-free-filter]').forEach(b=>{
 const on=b.hasAttribute('data-category-filter')?listSelectedCategories.has(b.dataset.categoryFilter):b.hasAttribute('data-price-level')?listSelectedPriceLevels.has(b.dataset.priceLevel):listFreeOnly;
 b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));
 });
 priceFilterSection.classList.toggle('hidden',!listSelectedCategories.has('Kajálda'));
 activeFilterCount.textContent=count?`${count} aktív`:'Mind';
 filterResultsCount.textContent=`${getListPlaces().length} hely`;
}
function setMobileMenuOpen(isOpen) {
	if (!isMobile() && isOpen) {
		return;
	}

	filterPanel.classList.toggle("mobile-open", isOpen);
	mobileMenuButton.setAttribute("aria-expanded", String(isOpen));
	document.body.classList.toggle("mobile-menu-open", isOpen);

	if (isOpen) {
		trackAnalyticsEvent("filter_open");
		if (!vmListSheetActive()) setListOpen(false);
		setDesktopEventsOpen(false);
		closePlaceDetails();
	}

	if (!isOpen) {
		placeSearchResults.classList.add("hidden");
        syncFilterControls(); updateResultSummary();
	}
    vmSyncListSheet();
	updateUiBackdrop();
}

function updateUiBackdrop() {
	const mobilePages = window.matchMedia("(max-width:768px) and (orientation:portrait)").matches;
	const shouldShow = isMobile() && (
		filterPanel.classList.contains("mobile-open") ||
		(!mobilePages && (listPanel.classList.contains("open") ||
		desktopEventsPanel.classList.contains("open")))
	);

	uiBackdrop.classList.toggle("open", shouldShow);
	uiBackdrop.setAttribute("aria-hidden", String(!shouldShow));
}

function closeTransientPanels() {
	setMobileMenuOpen(false);
	setListOpen(false);
	setDesktopEventsOpen(false);
}

// Details
function getMobileSheetMetrics() {
	const viewportHeight = getStableViewportHeight();
	const top = document.querySelector(".mobile-topbar")?.getBoundingClientRect().height || SHEET_TOP_GAP;
	const bottom = document.getElementById("vmMobileNav")?.getBoundingClientRect().height || 66;
	const expandedHeight = Math.max(SHEET_COLLAPSED_HEIGHT, viewportHeight - top - bottom);

	return {
		expandedHeight,
		travel: Math.max(1, expandedHeight - SHEET_COLLAPSED_HEIGHT)
	};
}

function applyDetailsSheetProgress(progress) {
	if (!isMobilePortrait()) {
		return;
	}

	const safeProgress = clamp(progress, 0, 1);
	const { expandedHeight } = getMobileSheetMetrics();
	const height = SHEET_COLLAPSED_HEIGHT + ((expandedHeight - SHEET_COLLAPSED_HEIGHT) * safeProgress);
	const side = 10 * (1 - safeProgress);
	const bottom = 10 * (1 - safeProgress);
	const topRadius = 22 + (2 * safeProgress);
	const bottomRadius = 22 * (1 - safeProgress);
	const contentOpacity = clamp((safeProgress - 0.18) / 0.55, 0, 1);
	const hintOpacity = 0.8 * (1 - safeProgress);

	detailsSheetProgress = safeProgress;
	detailsPanel.style.height = `${height}px`;
	detailsPanel.style.left = `${side}px`;
	detailsPanel.style.right = `${side}px`;
	detailsPanel.style.bottom = `${bottom}px`;
	detailsPanel.style.borderRadius = `${topRadius}px ${topRadius}px ${bottomRadius}px ${bottomRadius}px`;
	detailsPanel.style.setProperty("--details-content-opacity", contentOpacity.toFixed(3));
	detailsPanel.style.setProperty("--details-hint-opacity", hintOpacity.toFixed(3));
	detailsBackdrop.style.background = `rgba(3, 8, 14, ${(0.42 * safeProgress).toFixed(3)})`;

	if (safeProgress > 0) {
		detailsBackdrop.classList.add("open");
		detailsBackdrop.setAttribute("aria-hidden", "false");
	}
}

function clearDetailsDragStyles() {
	detailsPanel.style.transform = "";
	detailsPanel.style.height = "";
	detailsPanel.style.left = "";
	detailsPanel.style.right = "";
	detailsPanel.style.bottom = "";
	detailsPanel.style.borderRadius = "";
	detailsPanel.style.removeProperty("--details-content-opacity");
	detailsPanel.style.removeProperty("--details-hint-opacity");
	detailsBackdrop.style.background = "";
}

function settleDetailsPanel(expanded) {
	const level = expanded ? 1 : 0;
	detailsSheetProgress = level;
	detailsPanel.classList.remove("vm-sheet-middle");
	detailsPanel.classList.remove("dragging", "drag-ready");
	detailsPanel.classList.toggle("expanded", expanded);
	detailsDragHintText.textContent = "Húzd fel a részletekhez";
	detailsBackdrop.classList.toggle("open", expanded && isMobilePortrait());
	detailsBackdrop.setAttribute("aria-hidden", String(!(expanded && isMobilePortrait())));
	requestAnimationFrame(clearDetailsDragStyles);
}

function getPlaceImageHtml(place) {
	if (!place.image) {
		const category = place.categories[0] || "";
		const symbol = (CATEGORY_MARKER_CONFIG[category] || DEFAULT_MARKER_CONFIG).symbol;
		return `<div class="place-image place-image-placeholder" aria-hidden="true">${symbol}</div>`;
	}

	return `<img class="place-image" src="${escapeHtml(place.image)}" alt="${escapeHtml(place.name)}" loading="lazy" decoding="async">`;
}

function getNextMonthlyOccurrence(event, referenceDate = new Date()) {
	const currentOccurrence = getNthWeekdayDate(
		referenceDate.getFullYear(),
		referenceDate.getMonth(),
		event.recurrenceOrdinal,
		event.recurrenceWeekday
	);

	if (currentOccurrence && startOfDay(currentOccurrence) >= startOfDay(referenceDate)) {
		return currentOccurrence;
	}

	const nextMonth = new Date(referenceDate.getFullYear(), referenceDate.getMonth() + 1, 1);
	return getNthWeekdayDate(
		nextMonth.getFullYear(),
		nextMonth.getMonth(),
		event.recurrenceOrdinal,
		event.recurrenceWeekday
	);
}

function getPlaceFreeEvents(place, referenceDate = new Date()) {
	if (!isMuseumPlace(place)) {
		return [];
	}

	const monthNumber = referenceDate.getMonth() + 1;
	return events
		.filter((event) => Number(event.placeId) === Number(place.id))
		.map((event) => {
			if (event.recurrenceType === "monthly_rule") {
				const occurrenceDate = getNthWeekdayDate(
					referenceDate.getFullYear(),
					referenceDate.getMonth(),
					event.recurrenceOrdinal,
					event.recurrenceWeekday
				);

				return occurrenceDate ? { ...event, occurrenceDate } : null;
			}

			if (event.startMonth && monthRangeContains(monthNumber, event.startMonth, event.endMonth)) {
				return { ...event, occurrenceDate: null };
			}

			return null;
		})
		.filter(Boolean);
}

function getFreeEntryHtml(place) {
	const blocks = [];

	if (place.isFree) {
		return `
			<div class="free-entry-card permanent">
				<div class="free-entry-icon" aria-hidden="true">✓</div>
				<div>
					<strong>Ingyenes belépés</strong>
					<span>A hely ingyenesen látogatható.</span>
				</div>
			</div>
		`;
	}

	getPlaceFreeEvents(place).forEach((event) => {
		if (event.recurrenceType === "monthly_rule" && event.occurrenceDate) {
			const nextOccurrence = getNextMonthlyOccurrence(event);
			const occurrenceLabel = nextOccurrence
				? `${nextOccurrence.getMonth() === new Date().getMonth() ? "Ebben a hónapban" : "Következő alkalom"}: ${formatOccurrenceDate(nextOccurrence)}.`
				: "";

			blocks.push(`
				<div class="free-entry-card scheduled">
					<div class="free-entry-icon" aria-hidden="true">◷</div>
					<div>
						<strong>Ingyenes látogatási nap</strong>
						<span>${escapeHtml(getMonthlyRuleLabel(event.recurrenceOrdinal, event.recurrenceWeekday))}.</span>
						${occurrenceLabel ? `<span class="free-entry-date">${escapeHtml(occurrenceLabel)}</span>` : ""}
					</div>
				</div>
			`);
			return;
		}

		blocks.push(`
			<div class="free-entry-card scheduled">
				<div class="free-entry-icon" aria-hidden="true">◷</div>
				<div>
					<strong>Ingyenes látogatási időszak</strong>
					<span>${escapeHtml(getMonthRangeLabel(event.startMonth, event.endMonth || event.startMonth))}.</span>
				</div>
			</div>
		`);
	});

	return blocks.join("");
}

function formatVisitDuration(min, max) {
 const fmt = n => n < 60 ? `${n} perc` : `${Math.floor(n/60)} óra${n%60 ? ` ${n%60} perc` : ""}`;
 if (min == null && max == null) return "";
 if (min == null || max == null || min === max) return fmt(min ?? max);
 if (max < 60) return `${min}–${max} perc`;
 if (min >= 60 && min%60 === 0 && max%60 === 0) return `${min/60}–${max/60} óra`;
 return `${fmt(min)} – ${fmt(max)}`;
}
function openPlaceDetails(placeId, options = {}) {
	const place = getPlaceById(placeId);
	if (!place) {
		return;
	}

	// Fetch the large text fields only for the currently opened place.
	if (!options.skipTracking && place.description === "Betöltés…") fetchPlaceDetails(place.id).then((details) => {
		place.description = details.description || "Nincs megadva leírás.";
		place.ticketInfo = details.ticket_info || "Nincs megadva jegyinformáció.";
    place.ticketPrices = details.ticket_prices || null;
		place.openingHours = details.opening_hours || "Nincs megadva nyitvatartás.";
    place.openingSchedule = details.opening_schedule || null;
		if (detailsPanel.classList.contains("open") && detailsPanel.dataset.placeId === String(place.id)) {
			openPlaceDetails(place.id, { ...options, panMap: false, skipTracking: true });
		}
	}).catch((error) => {
		console.error("Hely részleteinek betöltése sikertelen:", error);
		place.description = "A leírás nem tölthető be. Próbáld újra később.";
		place.ticketInfo = "A jegyinformáció nem tölthető be.";
		place.openingHours = "A nyitvatartás nem tölthető be.";
		if (detailsPanel.classList.contains("open") && detailsPanel.dataset.placeId === String(place.id)) {
			openPlaceDetails(place.id, { ...options, panMap: false, skipTracking: true });
		}
	});
	if (!options.skipTracking) trackAnalyticsEvent("place_open", { category: place.categories[0] || "Hely" });

	const { preserveEventMarker = false, panMap = true } = options;
	if (!preserveEventMarker) {
		clearEventFocusMarker();
	}

	setSelectedMarker(place.id);
	setMobileMenuOpen(false);
	setDesktopEventsOpen(false);

	const preserveSheet = options.skipTracking && detailsPanel.dataset.placeId === String(place.id) && detailsPanel.classList.contains("open");
	detailsPanel.dataset.placeId = String(place.id);
	detailsPanel.dataset.eventId = "";
	detailsPanel.classList.add("open");
	detailsPanel.setAttribute("aria-hidden", "false");
	document.body.classList.add("details-open");

	if (isMobilePortrait() && !preserveSheet) {
		detailsPanel.classList.remove("expanded", "vm-sheet-middle");
		detailsSheetProgress = 0;
		detailsBackdrop.classList.remove("open");
		detailsBackdrop.setAttribute("aria-hidden", "true");
	}

	const categoryTags = place.categories
		.map((category) => `<span class="category-tag">${escapeHtml(category)}</span>`)
		.join("");
	const priceHtml = isFoodPlace(place) && place.priceLevel
		? `<span class="price-badge ${place.priceLevel}">${place.priceLevel === "cheap" ? "Olcsó" : "Drága"}</span>`
		: "";
	const freeEntryHtml = getFreeEntryHtml(place);
	const ticketInfoHtml = place.ticketPrices?.items?.length ? formatTicketPrices(place.ticketPrices) : place.ticketInfo && place.ticketInfo !== "Nincs megadva jegyinformáció."
		? `<p>${escapeHtml(place.ticketInfo)}</p>`
		: !freeEntryHtml
			? `<p>Nincs megadva jegyinformáció.</p>`
			: "";
	const websiteHtml = place.website
		? `
			<section class="info-block">
				<h3>Weboldal</h3>
				<a class="website-link" href="${escapeHtml(place.website)}" target="_blank" rel="noopener noreferrer">Hivatalos weboldal ↗</a>
			</section>
		`
		: "";

	// Google Maps directions: use the stored marker coordinates as the destination.
	const hasDirections = Number.isFinite(place.latitude) && Number.isFinite(place.longitude)
		&& Math.abs(place.latitude) <= 90 && Math.abs(place.longitude) <= 180;
	const directionsUrl = hasDirections
		? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${place.latitude},${place.longitude}`)}`
		: "";

	detailsContent.innerHTML = `
		<div class="details-summary">
			${getPlaceImageHtml(place)}
			<div class="details-summary-text">
				<span class="details-city">${escapeHtml(place.city || "Hely")}</span>
				<h2>${escapeHtml(place.name)} ${getNewPlaceBadge(place)}</h2>
				<div class="category-list">${categoryTags}</div>
                <div id="vmPlaceMarkActions" data-place-id="${Number(place.id)}"></div>
                ${!place.isEventOnly ? `<div id="vmReviewQuick" hidden></div>` : ""}
			</div>
		</div>

		<div class="details-full-content">
            <section id="vmPlaceVisitorsSection" class="info-block" data-place-id="${Number(place.id)}" hidden></section>
			<section class="info-block">
				<h3>Cím</h3>
				<p>${escapeHtml(place.address)}</p>
                <div class="vm-place-share-actions">
                    ${directionsUrl ? `<a class="vm-directions-link" href="${escapeHtml(directionsUrl)}" target="_blank" rel="noopener noreferrer"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 11 19-9-9 19-2-8-8-2Z"/></svg><span>Útvonaltervezés</span><span aria-hidden="true">↗</span></a>` : ""}
                    <button type="button" class="vm-place-share" data-share-place="${Number(place.id)}" aria-label="Hely megosztása" title="Hely megosztása"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.7 10.5 6.6-4m-6.6 7 6.6 4"/></svg></button>
                    <span class="vm-share-status" role="status" aria-live="polite"></span>
                </div>
			</section>

			${priceHtml ? `<section class="info-block"><h3>Árkategória</h3>${priceHtml}</section>` : ""}

			<section class="info-block">
				<h3>Leírás</h3>
				<p>${escapeHtml(place.description)}</p>
			</section>

			<div class="vm-desktop-info-pair">
				<section class="vm-desktop-info-card"><span class="vm-info-icon">◷</span><strong>Nyitvatartás</strong><div class="vm-info-expand">${place.openingSchedule ? formatOpeningSchedule(place.openingSchedule) : escapeHtml(place.openingHours)}</div></section>
				<section class="vm-desktop-info-card"><span class="vm-info-icon">▤</span><strong>Belépőjegy</strong><div class="vm-info-expand">${ticketInfoHtml}${freeEntryHtml}</div></section>
			</div>
			<section class="info-block ticket-info-block vm-mobile-info-original">
				<h3>Jegyinformáció</h3>
				${ticketInfoHtml}
				${freeEntryHtml}
			</section>

			<section class="info-block vm-mobile-info-original">
				<h3>Nyitvatartás</h3>
				<p>${place.openingSchedule ? formatOpeningSchedule(place.openingSchedule) : escapeHtml(place.openingHours)}</p>
			</section>

            ${!place.isEventOnly && (place.visitMin != null || place.visitMax != null) ? `<section class="vm-visit-duration"><span class="vm-visit-icon" aria-hidden="true">◷</span><div><strong>Várható látogatási idő</strong><div>${escapeHtml(formatVisitDuration(place.visitMin, place.visitMax))}</div></div></section>` : ""}
			${websiteHtml}
            ${!place.isEventOnly ? `<section id="vmReviews" class="vm-reviews" data-place-id="${Number(place.id)}" hidden></section>` : ""}
            ${place.lastVerifiedOn && !place.isEventOnly ? `<p class="vm-verification-date">Adatok utolsó ellenőrzése: ${escapeHtml(new Date(place.lastVerifiedOn+"T12:00:00").toLocaleDateString("hu-HU",{year:"numeric",month:"long",day:"numeric"}))}</p>` : ""}
            ${!place.isEventOnly ? `<section id="vmPlaceReport" class="vm-place-report" data-place-id="${Number(place.id)}" hidden></section>` : ""}
		</div>
	`;

    if (window.vmRenderPlaceExtras) window.vmRenderPlaceExtras(place.id);
	if (panMap) {
		map.panTo([place.latitude, place.longitude], { animate: true, duration: 0.35 });
	}
}

// Place sharing: stable public URL, independent of filters and profile state.
function getPlaceShareUrl(placeId) {
    const url = new URL(window.location.href);
    url.search = "";
    url.hash = "";
    url.searchParams.set("place", String(placeId));
    return url.href;
}

async function sharePlace(button) {
    const place = getPlaceById(button.dataset.sharePlace);
    if (!place) return;
    const url = getPlaceShareUrl(place.id);
    const status = button.parentElement.querySelector(".vm-share-status");
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = "";
    try {
        if (window.matchMedia("(pointer: coarse)").matches && typeof navigator.share === "function") {
            try {
                await navigator.share({ title: place.name, url });
                return;
            } catch (error) {
                if (error.name === "AbortError") return;
            }
        }
        try {
            await navigator.clipboard.writeText(url);
            status.textContent = "Link másolva!";
        } catch {
            window.prompt("Másold ki a hely linkjét:", url);
        }
    } finally {
        button.disabled = false;
    }
}

function openSharedPlace() {
    const id = new URLSearchParams(window.location.search).get("place");
    if (id === null) return false;
    const place = /^\d+$/.test(id) && Number.isSafeInteger(Number(id)) ? getPlaceById(id) : null;
    if (!place) {
        window.alert("A megosztott hely nem érhető el.");
        return false;
    }
    focusPlace(place, true);
    return true;
}

function closePlaceDetails() {
	detailsSheetProgress = 0;
	detailsPanel.classList.remove("dragging", "drag-ready", "expanded", "vm-sheet-middle", "open");
	detailsPanel.setAttribute("aria-hidden", "true");
	document.body.classList.remove("details-open");
	detailsDragHintText.textContent = "Húzd fel a részletekhez";
	detailsBackdrop.classList.remove("open");
	detailsBackdrop.setAttribute("aria-hidden", "true");
	detailsPanel.dataset.placeId = "";
	detailsPanel.dataset.eventId = "";
	setSelectedMarker(null);
	clearEventFocusMarker();

	if (detailsPanel.contains(document.activeElement) && document.activeElement instanceof HTMLElement) {
		document.activeElement.blur();
	}

	requestAnimationFrame(clearDetailsDragStyles);
}

function expandPlaceDetails() {
	settleDetailsPanel(true);
}

function collapsePlaceDetails() {
	settleDetailsPanel(false);
	detailsPanel.scrollTop = 0;
}

function focusPlace(place, openDetails = true) {
	setMobileMenuOpen(false);
	setListOpen(false);
	setDesktopEventsOpen(false);
	clearEventFocusMarker();

	const marker = markerByPlaceId.get(place.id);
	if (marker && markerLayer.hasLayer(marker)) {
		markerLayer.zoomToShowLayer(marker, () => {
			map.setView([place.latitude, place.longitude], Math.max(map.getZoom(), 14), { animate: true });
			if (openDetails) {
				openPlaceDetails(place.id, { panMap: false });
			}
		});
		return;
	}

	map.setView([place.latitude, place.longitude], Math.max(map.getZoom(), 14), { animate: true });
	if (openDetails) {
		openPlaceDetails(place.id, { panMap: false });
	}
}

// Lightbox
function openImageLightbox(sourceImage) {
	if (!(sourceImage instanceof HTMLImageElement)) {
		return;
	}

	lightboxSourceImage = sourceImage;
	const rect = sourceImage.getBoundingClientRect();
	imageLightboxImage.src = sourceImage.src;
	imageLightboxImage.alt = sourceImage.alt || "";
	imageLightboxImage.style.top = `${rect.top}px`;
	imageLightboxImage.style.left = `${rect.left}px`;
	imageLightboxImage.style.width = `${rect.width}px`;
	imageLightboxImage.style.height = `${rect.height}px`;
	imageLightboxImage.style.borderRadius = "14px";
	imageLightbox.classList.add("open");
	imageLightbox.setAttribute("aria-hidden", "false");

	requestAnimationFrame(() => {
		requestAnimationFrame(() => {
			imageLightboxImage.style.top = "6dvh";
			imageLightboxImage.style.left = "4vw";
			imageLightboxImage.style.width = "92vw";
			imageLightboxImage.style.height = "88dvh";
			imageLightboxImage.style.borderRadius = "18px";
		});
	});
}

function closeImageLightbox() {
	if (!lightboxSourceImage) {
		return;
	}

	const rect = lightboxSourceImage.getBoundingClientRect();
	imageLightboxImage.style.top = `${rect.top}px`;
	imageLightboxImage.style.left = `${rect.left}px`;
	imageLightboxImage.style.width = `${rect.width}px`;
	imageLightboxImage.style.height = `${rect.height}px`;
	imageLightboxImage.style.borderRadius = "14px";
	imageLightbox.classList.remove("open");

	setTimeout(() => {
		imageLightbox.setAttribute("aria-hidden", "true");
		imageLightboxImage.src = "";
		lightboxSourceImage = null;
	}, 320);
}

// Drag
function startDetailsDrag(event) {
	if (!isMobilePortrait() || !detailsPanel.classList.contains("open")) {
		return;
	}

	const startedExpanded = detailsPanel.classList.contains("expanded");
	const onDragHandle = event.target instanceof Element && event.target.closest("#detailsDragZone");
	const onInteractive = event.target instanceof Element && event.target.closest("a, button, input, select, textarea");

	if ((startedExpanded && !onDragHandle) || onInteractive) {
		return;
	}

	detailsDragging = true;
	detailsDragStartY = event.clientY;
	detailsDragCurrentY = event.clientY;
	detailsDragStartedExpanded = startedExpanded;
	detailsDragStartProgress = detailsDragStartedExpanded ? 1 : 0;
	detailsDragCaptureElement = detailsDragStartedExpanded ? detailsDragZone : detailsPanel;
	detailsSheetProgress = detailsDragStartProgress;
	detailsPanel.classList.add("dragging");
	applyDetailsSheetProgress(detailsDragStartProgress);
	detailsDragCaptureElement.setPointerCapture(event.pointerId);
}

// Coalesce high-frequency pointer events into one DOM update per animation frame.
let detailsDragFrame = 0;
function moveDetailsDrag(event) {
	if (!detailsDragging) return;
	detailsDragCurrentY = event.clientY;
	if (detailsDragFrame) return;
	detailsDragFrame = requestAnimationFrame(() => {
		detailsDragFrame = 0;
		if (detailsDragging) renderDetailsDragPosition();
	});
}

function renderDetailsDragPosition() {
	const deltaY = detailsDragCurrentY - detailsDragStartY;

	if (!detailsDragStartedExpanded && deltaY > 0) {
		detailsPanel.style.transform = `translateY(${Math.min(deltaY, 120)}px)`;
		detailsPanel.classList.remove("drag-ready");
		detailsDragHintText.textContent = "Húzd fel a részletekhez";
		return;
	}

	const { travel } = getMobileSheetMetrics();
	const progress = detailsDragStartProgress - (deltaY / travel);
	detailsPanel.style.transform = "";
	applyDetailsSheetProgress(progress);

	if (!detailsDragStartedExpanded) {
		const readyToExpand = detailsSheetProgress >= DRAG_EXPAND_SNAP;
		detailsPanel.classList.toggle("drag-ready", readyToExpand);
		detailsDragHintText.textContent = readyToExpand
			? "Engedd el a megnyitáshoz"
			: "Húzd fel a részletekhez";
	}
}

function finishDetailsDrag(event) {
	if (!detailsDragging) return;
	if (detailsDragFrame) {
		cancelAnimationFrame(detailsDragFrame);
		detailsDragFrame = 0;
		renderDetailsDragPosition();
	}
	detailsDragging = false;
	const deltaY = detailsDragCurrentY - detailsDragStartY;
	detailsPanel.classList.remove("dragging");

	if (detailsDragCaptureElement?.hasPointerCapture(event.pointerId)) {
		detailsDragCaptureElement.releasePointerCapture(event.pointerId);
	}
	detailsDragCaptureElement = null;

	suppressDetailsClick = true;
	setTimeout(() => {
		suppressDetailsClick = false;
	}, 120);

	if (event.type === "pointercancel") { settleDetailsPanel(detailsDragStartedExpanded); return; }
	if (Math.abs(deltaY) < DRAG_TAP_THRESHOLD) { settleDetailsPanel(!detailsDragStartedExpanded); return; }
	if (!detailsDragStartedExpanded && deltaY > DRAG_CLOSE_THRESHOLD) { closePlaceDetails(); return; }
	const next = deltaY < -45 ? true : deltaY > 45 ? false : detailsDragStartedExpanded;
	settleDetailsPanel(next);
	if (!next) detailsPanel.scrollTop = 0;
}

// A címke csak akkor jelenjen meg ismét, ha az egér elhagyta az ikont.
document.addEventListener("pointerleave", (event) => {
    if (event.target instanceof Element && event.target.matches(".desktop-filter-item, .vm-free-filter-item")) {
        event.target.classList.remove("vm-tooltip-dismissed");
    }
}, true);

// Events
function handleFilterClick(event) {
    // Desktop: a kattintás után ne maradjon nyitva a hover/fókusz címke.
    const desktopFilter = event.target.closest(".desktop-filter-item, .vm-free-filter-item");
    if (desktopFilter && window.matchMedia("(min-width: 769px)").matches) {
        desktopFilter.classList.add("vm-tooltip-dismissed");
        if (event.target instanceof HTMLElement) event.target.closest("button")?.blur();
    }
	const listCategoryButton = event.target.closest("[data-list-category-filter]");
	if (listCategoryButton) {
		toggleListCategory(listCategoryButton.dataset.listCategoryFilter);
		return;
	}

	const listPriceButton = event.target.closest("[data-list-price-level]");
	if (listPriceButton) {
		toggleListPriceLevel(listPriceButton.dataset.listPriceLevel);
		return;
	}

	if (event.target.closest("[data-list-free-filter]")) {
		toggleListFreeOnly();
		return;
	}

	const filterChip = event.target.closest("[data-filter-chip-type]");
	if (filterChip) {
		removeFilterChip(filterChip.dataset.filterChipType, filterChip.dataset.filterChipValue);
		return;
	}

	const categoryButton = event.target.closest("[data-category-filter]");
	if (categoryButton) {
		if(vmListSheetActive()) {toggleListCategory(categoryButton.dataset.categoryFilter);vmSyncListSheet();} else toggleCategory(categoryButton.dataset.categoryFilter);
		return;
	}

	const priceButton = event.target.closest("[data-price-level]");
	if (priceButton) {
		if(vmListSheetActive()) {toggleListPriceLevel(priceButton.dataset.priceLevel);vmSyncListSheet();} else togglePriceLevel(priceButton.dataset.priceLevel);
		return;
	}

	if (event.target.closest("[data-free-filter]")) {
		if(vmListSheetActive()) {toggleListFreeOnly();vmSyncListSheet();} else toggleFreeOnly();
	}
}

document.addEventListener("click", handleFilterClick);

const renderMobileSearchResults = debounce(() => renderPlaceSearchResults(placeSearchInput, placeSearchResults));
const renderDesktopSearchResults = debounce(() => renderPlaceSearchResults(desktopPlaceSearchInput, desktopPlaceSearchResults));
const renderListSearchResults = debounce(() => renderPlaceList({ resetScroll: true }));

placeSearchInput.addEventListener("input", renderMobileSearchResults);
desktopPlaceSearchInput.addEventListener("input", ()=>{if(document.body.classList.contains("list-open") && window.matchMedia("(min-width:769px)").matches){listSearchInput.value=desktopPlaceSearchInput.value;renderPlaceList({resetScroll:true});desktopPlaceSearchResults.classList.add("hidden");return;}renderDesktopSearchResults();});

[[placeSearchInput, placeSearchResults], [desktopPlaceSearchInput, desktopPlaceSearchResults]].forEach(([input, results]) => {
	results.addEventListener("click", (event) => {
		const cityButton = event.target.closest("[data-search-city]");
        if (cityButton) { selectCityFromSearch(cityButton.dataset.searchCity); return; }
        const resultButton = event.target.closest("[data-search-place-id]");
		if (resultButton) {
			selectPlaceFromSearch(Number(resultButton.dataset.searchPlaceId));
		}
	});
});

mapEmptyResetButton.addEventListener("click", clearActiveFilters);

listSearchInput.addEventListener("input", renderListSearchResults);
listSortSelect.addEventListener("change", () => {
	trackAnalyticsEvent("list_sort", { mode: listSortSelect.value });
	renderPlaceList({ resetScroll: true });
});
placesListView.addEventListener("scroll", handleListScrollPerformance, { passive: true });
placesListView.addEventListener("click", (event) => {
	const button = event.target.closest("[data-list-place-id]");
	if (!button) {
		return;
	}

	const place = getPlaceById(Number(button.dataset.listPlaceId));
	if (place) {
		if (window.matchMedia('(min-width: 769px)').matches) setListOpen(false);
		focusPlace(place, true);
	}
});

helpButton.addEventListener("click", () => openOnboarding("help"));


onboardingClose.addEventListener("click", () => closeOnboarding());
onboardingBack.addEventListener("click", () => renderOnboardingPage(onboardingPageIndex - 1));
onboardingNext.addEventListener("click", () => {
	if (onboardingPageIndex < onboardingPages.length - 1) {
		renderOnboardingPage(onboardingPageIndex + 1);
		return;
	}

	closeOnboarding({ completed: true });
});

mobileMenuButton.addEventListener("click", () => {
	setMobileMenuOpen(!filterPanel.classList.contains("mobile-open"));
});

mobileListButton.addEventListener("click", () => {
	setListOpen(!listPanel.classList.contains("open"));
});
desktopListButton.addEventListener("click", () => {
	setListOpen(!listPanel.classList.contains("open"));
});
closeListButton.addEventListener("click", () => setListOpen(false));

mobileEventsButton.addEventListener("click", () => {
	setDesktopEventsOpen(!desktopEventsPanel.classList.contains("open"));
});
desktopEventsButton.addEventListener("click", () => {
	setDesktopEventsOpen(!desktopEventsPanel.classList.contains("open"));
});
desktopEventsClose.addEventListener("click", () => setDesktopEventsOpen(false));

desktopEventsList.addEventListener("click", (event) => {
	const button = event.target.closest("[data-event-focus-id]");
	if (button && !button.disabled) {
		focusEvent(Number(button.dataset.eventFocusId));
	}
});

uiBackdrop.addEventListener("click", ()=>{if(vmListSheetActive())setMobileMenuOpen(false);else closeTransientPanels();});
closeDetailsButton.addEventListener("click", closePlaceDetails);

detailsPanel.addEventListener("pointerdown", startDetailsDrag);
detailsPanel.addEventListener("pointermove", moveDetailsDrag);
detailsPanel.addEventListener("pointerup", finishDetailsDrag);
detailsPanel.addEventListener("pointercancel", finishDetailsDrag);

// A teljes adatlap tetején a lefelé húzás átveszi a panel mozgatását.
let sheetTouch = null;
detailsPanel.addEventListener("touchstart", e => {
    sheetTouch = null;
    if (!isMobilePortrait() || !detailsPanel.classList.contains("expanded") || e.touches.length !== 1 || e.target.closest("#detailsDragZone,button,a,input,select,textarea")) return;
    sheetTouch = { y:e.touches[0].clientY, x:e.touches[0].clientX, active:false };
}, {passive:true});
detailsPanel.addEventListener("touchmove", e => {
    if (!sheetTouch || e.touches.length !== 1) return;
    const t=e.touches[0];
    if (!sheetTouch.active) {
        if (detailsPanel.scrollTop > 1 || t.clientY < sheetTouch.y) { sheetTouch.y=t.clientY; sheetTouch.x=t.clientX; return; }
        if (t.clientY-sheetTouch.y < 8 || Math.abs(t.clientX-sheetTouch.x)>t.clientY-sheetTouch.y || !e.cancelable) return;
        sheetTouch.active=true;
        detailsPanel.classList.add("dragging");
    }
    if (e.cancelable) e.preventDefault();
    sheetTouch.delta=Math.max(0,t.clientY-sheetTouch.y);
    applyDetailsSheetProgress(1-sheetTouch.delta/getMobileSheetMetrics().travel);
}, {passive:false});
function endSheetTouch(e) {
    if (!sheetTouch) return;
    const gesture=sheetTouch; sheetTouch=null;
    if (!gesture.active) return;
    const collapse=e.type!=="touchcancel" && gesture.delta>45;
    settleDetailsPanel(!collapse);
    if (collapse) detailsPanel.scrollTop=0;
}
detailsPanel.addEventListener("touchend",endSheetTouch);
detailsPanel.addEventListener("touchcancel",endSheetTouch);


detailsContent.addEventListener("click", (event) => {
	if (suppressDetailsClick) {
		event.preventDefault();
		return;
	}

	const shareButton = event.target.closest("button[data-share-place]");
	if (shareButton) {
		void sharePlace(shareButton);
		return;
	}

	const clickedImage = event.target.closest("img.place-image");
	if (clickedImage) {
		openImageLightbox(clickedImage);
	}
});

imageLightboxClose.addEventListener("click", (event) => {
	event.stopPropagation();
	closeImageLightbox();
});
imageLightbox.addEventListener("click", (event) => {
	if (event.target === imageLightbox) {
		closeImageLightbox();
	}
});

detailsBackdrop.addEventListener("click", () => {
	if (isMobilePortrait() && detailsPanel.classList.contains("expanded")) {
		collapsePlaceDetails();
		return;
	}
	closePlaceDetails();
});

map.on("click", () => {
	clearEventFocusMarker();
	if (isMobileLandscape() && detailsPanel.classList.contains("open")) {
		closePlaceDetails();
	}
});

map.getContainer().addEventListener("pointerdown", (event) => {
	if (!(event.target instanceof Element)) {
		return;
	}

	const interactive = event.target.closest(".leaflet-marker-icon, .modern-cluster, .leaflet-control");
	if (!interactive && isMobile()) {
		setMobileMenuOpen(false);
		setListOpen(false);
		setDesktopEventsOpen(false);
	}
}, { passive: true });

document.addEventListener("click", (event) => {
	if (!event.target.closest(".map-search") && !event.target.closest(".desktop-search-dock")) {
		placeSearchResults.classList.add("hidden");
		desktopPlaceSearchResults.classList.add("hidden");
	}
});

document.addEventListener("keydown", (event) => {
	if (event.key !== "Escape") {
		return;
	}

	if (onboardingOverlay.classList.contains("open")) {
		closeOnboarding();
		return;
	}

	if (imageLightbox.classList.contains("open")) {
		closeImageLightbox();
		return;
	}
	if (vmListSheetActive()) {setMobileMenuOpen(false);return;}
	if (listPanel.classList.contains("open")) {
		if (!isMobilePortrait()) setListOpen(false);
		return;
	}
	if (filterPanel.classList.contains("mobile-open")) {
		setMobileMenuOpen(false);
		return;
	}
	if (desktopEventsPanel.classList.contains("open")) {
		if (!isMobilePortrait()) setDesktopEventsOpen(false);
		return;
	}
	if (detailsPanel.classList.contains("open")) {
		closePlaceDetails();
	}
});

window.addEventListener("resize", () => {
	updateVisualViewport();

	if (document.body.classList.contains("keyboard-open")) {
		return;
	}

	detailsDragging = false;
	clearDetailsDragStyles();

	if (!isMobile()) {
		setMobileMenuOpen(false);
		updateUiBackdrop();
	}


	if (!isMobilePortrait()) {
		detailsPanel.classList.remove("expanded");
		detailsBackdrop.classList.remove("open");
		detailsBackdrop.setAttribute("aria-hidden", "true");
	}

	setTimeout(() => map.invalidateSize(), 80);
});

// Init
window.openPlaceDetails = openPlaceDetails;

setupScrollFade(placesListView);
setupScrollFade(desktopEventsList);
setupScrollFade(document.querySelector(".mobile-menu-controls"));

updateVisualViewport({ force: true });
window.visualViewport?.addEventListener("resize", () => updateVisualViewport());
window.visualViewport?.addEventListener("scroll", () => updateVisualViewport());
window.addEventListener("orientationchange", () => {
	stableViewportHeight = 0;
	window.setTimeout(() => updateVisualViewport({ force: true }), 180);
});

document.addEventListener("focusout", () => {
	window.setTimeout(() => updateVisualViewport({ force: true }), 120);
});

async function initializeApp() {
	try {
		await Promise.all([
			loadAppVersion(),
            loadPublishedChangelog(),
			loadPlaces()
		]);
		await loadEvents();
		queuePlacePrefetch(getBrowseablePlaces());

		if (!isMobile()) {
			setDesktopEventsOpen(true);
		}

		map.invalidateSize();

		const openedSharedPlace = openSharedPlace();
		if (!openedSharedPlace && !hasSeenOnboarding()) {
			window.setTimeout(() => openOnboarding("first_visit"), 280);
		}
	} finally {
		loadingIndicator.classList.add("hidden");
	}
}

initializeApp();

/* Profile integrations: reuse existing marker and list renderers. */
window.vmGetPlaceById=(id)=>getPlaceById(Number(id));
window.vmNavigateToPlace=(id)=>{const p=getPlaceById(Number(id));if(p)focusPlace(p,true)};
window.vmRefreshVisitedFilter=()=>{refreshStatusMarkers(); applyFilters();renderPlaceList()};

// Desktop notification bell opens the published changelog.
document.getElementById("desktopNewsButton")?.addEventListener("click",openChangelog);
document.getElementById("mobileNewsButton")?.addEventListener("click",openChangelog);
function vmCloseNews(event) {
 event?.preventDefault(); event?.stopPropagation();
 const overlay=document.getElementById('vmNewsOverlay');
 if (overlay) { overlay.hidden=true; overlay.style.display='none'; }
}
document.getElementById('vmNewsClose')?.addEventListener('click',vmCloseNews,true);
// Keep this button outside the scrolling details panel, so it never moves with the image.
const vmDesktopDetailClose=document.getElementById('vmDesktopDetailClose');
vmDesktopDetailClose?.addEventListener('click',()=>document.getElementById('closeDetailsButton')?.click());
const vmDetailsPanel=document.getElementById('detailsPanel');
if(vmDetailsPanel && vmDesktopDetailClose){
 const sync=()=>{const open=vmDetailsPanel.classList.contains('open');vmDesktopDetailClose.classList.toggle('vm-visible',open);document.getElementById('vmDetailsDock')?.classList.toggle('open',open)};
 new MutationObserver(sync).observe(vmDetailsPanel,{attributes:true,attributeFilter:['class']});sync();
}
document.getElementById('vmNewsOverlay')?.addEventListener('click',e=>{if(e.target===e.currentTarget)vmCloseNews(e)});

// Event panel uses the same integrated edge-close treatment as place details.
document.getElementById('vmDesktopEventsEdgeClose')?.addEventListener('click',()=>document.getElementById('desktopEventsClose')?.click());

document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.getElementById('vmNewsOverlay')?.hidden)vmCloseNews(e)});

window.vmGetStatsPlaces=()=>vmStatsPlacesReady ? getBrowseablePlaces().map(p=>({id:p.id,city:p.city,categories:p.categories.map(c=>({name:c,symbol:(CATEGORY_MARKER_CONFIG[c]||DEFAULT_MARKER_CONFIG).symbol}))})) : null;

// Refaktor 80: mobile navigation uses existing panel controllers.
(() => {
 const nav=document.getElementById('vmMobileNav'); if(!nav)return;
 const profile=document.getElementById('vmProfileOverlay');
 const count=document.getElementById('mobileEventCount');
 const badge=document.getElementById('vmMobileNavCount');
 const query=window.matchMedia('(max-width:768px) and (orientation:portrait)');
 const sync=()=>{
   nav.hidden=!query.matches;
   const tab=!profile.hidden?'profile':listPanel.classList.contains('open')?'list':desktopEventsPanel.classList.contains('open')?'events':'map';
   const page=query.matches?tab:'map';
   if(query.matches)document.body.dataset.vmMobilePage=page;else delete document.body.dataset.vmMobilePage;
   const mapElement=document.getElementById('map');
   const mapHidden=query.matches&&page!=='map';
   mapElement.inert=mapHidden;
   if(mapHidden)mapElement.setAttribute('aria-hidden','true');else mapElement.removeAttribute('aria-hidden');
   const dialog=profile.querySelector('.vm-dialog');
   dialog.setAttribute('role',query.matches?'region':'dialog');
   if(query.matches)dialog.removeAttribute('aria-modal');else dialog.setAttribute('aria-modal','true');
   nav.querySelectorAll('[data-vm-tab]').forEach(b=>{if(b.dataset.vmTab===tab)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
   badge.textContent=count.textContent;badge.hidden=!(Number(count.textContent)>0);
 };
 nav.addEventListener('click',e=>{
   const b=e.target.closest('[data-vm-tab]');if(!b)return;
   if(b.getAttribute('aria-current')==='page')return;
   if(!profile.hidden)document.getElementById('vmCloseProfile').click();
   switch(b.dataset.vmTab){
     case 'map':closeTransientPanels();closePlaceDetails();break;
     case 'list':setListOpen(true);break;
     case 'events':setDesktopEventsOpen(true);break;
     case 'profile':closeTransientPanels();closePlaceDetails();document.querySelector('.mobile-topbar .vm-profile-trigger').click();break;
   }sync();
 });
 const observer=new MutationObserver(sync);
 observer.observe(document.body,{attributes:true,attributeFilter:['class']});
 observer.observe(profile,{attributes:true,attributeFilter:['hidden']});
 observer.observe(count,{childList:true,characterData:true,subtree:true});
 query.addEventListener('change',()=>{sync();updateUiBackdrop();});sync();
})();

// Refaktor 81: reuse the existing place/city search and selection logic.
(() => {
 const input=document.getElementById('vmMobileMapInput'), results=document.getElementById('vmMobileMapResults');
 if(!input||!results)return;
 const hide=()=>{results.classList.add('hidden');};
 const render=debounce(()=>{if(document.activeElement===input)renderPlaceSearchResults(input,results);});
 input.addEventListener('input',render);
 input.addEventListener('focus',render);
 const choose=button=>{
   if(!button)return;
   input.blur(); hide();
   if(button.dataset.searchCity!==undefined)selectCityFromSearch(button.dataset.searchCity);
   else selectPlaceFromSearch(Number(button.dataset.searchPlaceId));
   input.value=placeSearchInput.value;
 };
 results.addEventListener('click',e=>choose(e.target.closest('[data-search-city],[data-search-place-id]')));
 input.addEventListener('keydown',e=>{if(e.key==='Escape'){hide();input.blur();}if(e.key==='Enter'){e.preventDefault();choose(results.querySelector('button'));}});
 document.addEventListener('pointerdown',e=>{if(!e.target.closest('#vmMobileMapSearch'))hide();});
 document.getElementById('vmMobileNav')?.addEventListener('click',hide);
})();

// Refaktor 82 – mobil szűrőlap, a meglévő szűrőállapotot használja.
(() => {
 const heading=filterPanel.querySelector('.mobile-menu-heading');
 const controls=filterPanel.querySelector('.mobile-menu-controls');
 const close=document.createElement('button'); close.type='button'; close.className='vm-sheet-close'; close.setAttribute('aria-label','Szűrők bezárása'); close.textContent='×'; heading.append(close);
 const footer=document.createElement('div'); footer.className='vm-sheet-footer';
 const reset=document.createElement('button'); reset.type='button'; reset.textContent='Törlés';
 const done=document.createElement('button'); done.type='button'; done.textContent='Találatok megjelenítése';
 footer.append(reset,done); filterPanel.append(footer);
 const summary=filterPanel.querySelector('.filter-summary');
 const queryLayout=matchMedia('(max-width:768px) and (orientation:portrait)');
 const priceHeading=filterPanel.querySelector("#priceFilterSection > strong");
 const syncLayout=()=>{
   if(priceHeading) priceHeading.textContent=queryLayout.matches?"Kajálda – árkategória":"Árkategória";
   if(queryLayout.matches){ footer.prepend(summary); }
   else { controls.append(summary); }
 };
 queryLayout.addEventListener('change',syncLayout); syncLayout();
 const label=document.createElement('span'); label.className='vm-mobile-filter-label'; label.textContent='Szűrők'; mobileMenuButton.append(label);
 close.addEventListener('click',()=>setMobileMenuOpen(false)); done.addEventListener('click',()=>setMobileMenuOpen(false)); reset.addEventListener('click',()=>{if(vmListSheetActive()){listSelectedCategories.clear();listSelectedPriceLevels.clear();listFreeOnly=false;syncListFilterControls();renderPlaceList({resetScroll:true});vmSyncListSheet();}else clearActiveFilters();});
 const query=matchMedia('(max-width:768px) and (orientation:portrait)');
 const sync=()=>{ const open=filterPanel.classList.contains('mobile-open'); filterPanel.inert=query.matches&&!open; if(query.matches)filterPanel.setAttribute('aria-hidden',String(!open));else filterPanel.removeAttribute('aria-hidden'); };
 new MutationObserver(sync).observe(filterPanel,{attributes:true,attributeFilter:['class']}); query.addEventListener('change',sync); sync();
})();

// Refaktor 84.1 – közös mobil szűrőfelület, külön meglévő listaállapot.
(()=>{const b=document.createElement('button');b.type='button';b.id='vmListSheetButton';b.setAttribute('aria-controls','filterPanel');b.textContent='Szűrők';listFilterRow.after(b);b.addEventListener('click',()=>{listSearchInput.blur();setMobileMenuOpen(true);});vmSyncListSheet();})();
