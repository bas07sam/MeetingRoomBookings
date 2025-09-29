// script.js — نهائي (مودال منبثق + تبويبات + رأس ساعات من سطرين + سكرول الجوال يعمل)

import { initializeApp } from "https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/11.4.0/firebase-analytics.js";
import {
  getDatabase,
  ref,
  set,
  onValue,
  runTransaction
} from "https://www.gstatic.com/firebasejs/11.4.0/firebase-database.js";
import { DateTime } from 'https://cdn.jsdelivr.net/npm/luxon@3.4.0/build/es6/luxon.min.js';

/******************************************
 * 1) Firebase
 ******************************************/
const firebaseConfig = {
  apiKey: "AIzaSyAJ0-sORcqWQKzg9WNi8P_quqD-ME_J5-c",
  authDomain: "meetingroombookings-d9610.firebaseapp.com",
  databaseURL: "https://meetingroombookings-d9610-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "meetingroombookings-d9610",
  storageBucket: "meetingroombookings-d9610.firebasestorage.app",
  messagingSenderId: "824651712573",
  appId: "1:824651712573:web:8191671d8a96ca12638254",
  measurementId: "G-M03PZVMB10"
};
const app = initializeApp(firebaseConfig);
getAnalytics(app);
const database = getDatabase(app);

/******************************************
 * 2) إعدادات
 ******************************************/
const ADMIN_CODE = "332211";
const rooms = [
  { id: "floor2", name: "الدور الثاني" },
  { id: "floor3", name: "الدور الثالث (الكبرى)" }
];
const days  = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس"];
const times = generateTimes12(7, 19); // 7:00 ص → 7:00 م (كل 30 دقيقة)

let roomsBookings = {};
let lastBooking   = null;

/** تبويب الغرف */
const LAST_ROOM_KEY = "last_room_tab_v3";
let activeRoomId = (localStorage.getItem(LAST_ROOM_KEY) || "floor3");

/******************************************
 * 3) دوال مساعدة
 ******************************************/
function generateTimes12(start24, end24) {
  const result = [];
  for (let i = start24 * 2; i < end24 * 2; i++) {
    const hour24 = Math.floor(i / 2);
    const minute = (i % 2) * 30;
    const hour12 = (hour24 % 12) || 12;
    const ampm = hour24 < 12 ? "ص" : "م";
    const minuteStr = minute === 0 ? "00" : "30";
    result.push(`${hour12.toString().padStart(2, '0')}:${minuteStr} ${ampm}`);
  }
  return result;
}
function initEmptyBookings() {
  return Array.from({ length: days.length }, () =>
    Array(times.length).fill(null)
  );
}
function normalizeRoomBookings(data) {
  const normalized = [];
  for (let d = 0; d < days.length; d++) {
    const dayData = (data && data[d]) ? data[d] : {};
    normalized[d] = times.map((_, t) =>
      dayData[t] !== undefined ? dayData[t] : null
    );
  }
  return normalized;
}
function normalizeRoomsData(snapshotVal) {
  const result = {};
  if (snapshotVal && snapshotVal.bookings && !snapshotVal.rooms) {
    result["floor2"] = normalizeRoomBookings(snapshotVal.bookings);
    result["floor3"] = initEmptyBookings();
    return result;
  }
  const roomsNode = snapshotVal && snapshotVal.rooms ? snapshotVal.rooms : {};
  rooms.forEach(r => {
    result[r.id] = normalizeRoomBookings(roomsNode[r.id]?.bookings || null);
  });
  return result;
}
function bookingTypeToClass(type) {
  return type ? "type-" + type.replace(/\s|\./g, "_") : "";
}
function isSameBooking(a, b) {
  return a && b && a.type === b.type && a.owner === b.owner;
}
function promptAdminCode(message = "أدخل رمز الحذف:") {
  const code = prompt(message);
  return code === ADMIN_CODE;
}

/******************************************
 * 4) تبويبات + مودال منبثق
 ******************************************/
function ensureTabsUI() {
  const container = document.getElementById("roomsContainer");
  if (!container) return;

  if (!document.querySelector(".room-tabs")) {
    const tabs = document.createElement("div");
    tabs.className = "room-tabs";
    rooms.forEach(r => {
      const btn = document.createElement("button");
      btn.className = "room-tab";
      btn.type = "button";
      btn.dataset.room = r.id;
      btn.setAttribute("role", "tab");
      btn.textContent = r.name;
      btn.addEventListener("click", () => openRoomTab(r.id));
      tabs.appendChild(btn);
    });
    container.parentElement.insertBefore(tabs, container);
  }
  updateTabsActiveState();
}
function updateTabsActiveState() {
  document.querySelectorAll(".room-tab").forEach(b => {
    b.setAttribute("aria-selected", b.dataset.room === activeRoomId ? "true" : "false");
  });
}
function openRoomTab(roomId) {
  activeRoomId = roomId;
  localStorage.setItem(LAST_ROOM_KEY, activeRoomId);
  document.querySelectorAll("section.room-section").forEach(sec => {
    sec.hidden = (sec.dataset.room !== activeRoomId);
  });
  updateTabsActiveState();
}

// مودال يظهر مرة واحدة فقط
function showUpdateModalOnce() {
  const KEY = "rooms_update_seen_modal_v4";
  if (localStorage.getItem(KEY) === "1") return;
  const modal = document.getElementById("updateModalFull");
  if (!modal) return;
  modal.classList.add("show");
  const close = () => { localStorage.setItem(KEY, "1"); modal.classList.remove("show"); };
  modal.querySelector(".update-backdrop")?.addEventListener("click", close);
  modal.querySelector("#updateClose")?.addEventListener("click", close);
}

/******************************************
 * 5) onValue
 ******************************************/
const rootRef = ref(database, '/');
onValue(rootRef, snapshot => {
  roomsBookings = normalizeRoomsData(snapshot.val());
  populateTimeSelects();
  ensureTabsUI();
  renderAllRooms();
  showUpdateModalOnce();
});

/******************************************
 * 6) رسم الجداول
 ******************************************/
function renderAllRooms() {
  const container = document.getElementById("roomsContainer");
  if (!container) return;
  container.innerHTML = "";

  rooms.forEach(room => {
    const section = document.createElement("section");
    section.className = "room-section";
    section.dataset.room = room.id;
    section.hidden = (room.id !== activeRoomId);

    const title = document.createElement("h2");
    title.className = "room-title";
    title.textContent = room.name;
    section.appendChild(title);

    // غلاف التمرير
    const wrapper = document.createElement("div");
    wrapper.className = "table-wrapper";

    // الجدول
    const table = document.createElement("table");
    table.classList.add("room-table");

    // ===== رأس الجدول مع الوقت على سطرين =====
    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    const th0 = document.createElement("th");
    th0.textContent = "اليوم / الوقت";
    headRow.appendChild(th0);

    times.forEach(t => {
      const [tPart, ampm] = t.split(" ");
      const th = document.createElement("th");
      th.innerHTML = `<div class="time-head"><span class="t">${tPart}</span><span class="ampm">${ampm || ""}</span></div>`;
      headRow.appendChild(th);
    });

    thead.appendChild(headRow);
    table.appendChild(thead);
    // =========================================

    // الجسم
    const tbody = document.createElement("tbody");
    const roomGrid = roomsBookings[room.id] || initEmptyBookings();

    days.forEach((dayName, d) => {
      const tr = document.createElement("tr");

      const tdDay = document.createElement("td");
      tdDay.textContent = dayName;
      tr.appendChild(tdDay);

      let t = 0;
      while (t < times.length) {
        const entry = roomGrid[d][t];
        if (!entry) {
          const td = document.createElement("td");
          td.classList.add("freeCell");
          tr.appendChild(td);
          t++;
        } else {
          let span = 1;
          while (t + span < times.length && isSameBooking(entry, roomGrid[d][t + span])) span++;
          const td = document.createElement("td");
          td.colSpan = span;
          td.classList.add("bookedCell", bookingTypeToClass(entry.type));
          td.title = `تفاصيل: ${entry.type}${entry.owner ? " - " + entry.owner : ""}\n(${times[t]} → ${times[t+span-1]})`;
          td.dataset.room  = room.id;
          td.dataset.day   = d.toString();
          td.dataset.start = t.toString();
          td.dataset.span  = span.toString();

          const divType = document.createElement("div");
          divType.textContent = entry.type;
          divType.style.fontWeight = "700";
          td.appendChild(divType);

          if (entry.owner) {
            const divOwner = document.createElement("div");
            divOwner.classList.add("small-text");
            divOwner.textContent = entry.owner;
            td.appendChild(divOwner);
          }

          td.addEventListener("click", (ev) => {
            if (ev.detail === 3) handleSecretDelete(td);
          });

          tr.appendChild(td);
          t += span;
        }
      }

      tbody.appendChild(tr);
    });

    table.appendChild(tbody);

    // التجميع
    wrapper.appendChild(table);
    section.appendChild(wrapper);
    container.appendChild(section);
  });

  updateTabsActiveState();
}

/******************************************
 * 7) أوقات القائمة
 ******************************************/
function populateTimeSelects() {
  const startSel = document.getElementById("startTimeSelect");
  const endSel   = document.getElementById("endTimeSelect");
  if (!startSel || !endSel) return;
  startSel.innerHTML = "";
  endSel.innerHTML   = "";
  times.forEach((t, i) => {
    const o1 = document.createElement("option");
    const o2 = document.createElement("option");
    o1.value = o2.value = i;
    o1.text  = o2.text  = t;
    startSel.appendChild(o1);
    endSel.appendChild(o2);
  });
}

/******************************************
 * 8) الحجز
 ******************************************/
function bookSlot() {
  const roomId       = document.getElementById("roomSelect").value;
  const dayRaw       = document.getElementById("daySelect").value;
  const startRaw     = document.getElementById("startTimeSelect").value;
  const endRaw       = document.getElementById("endTimeSelect").value;
  const bookingType  = document.getElementById("bookingTypeSelect").value.trim();
  const meetingOwner = document.getElementById("meetingOwner").value.trim();

  const dayIndex   = Number(dayRaw);
  const startIndex = Number(startRaw);
  const endIndex   = Number(endRaw);

  if (!roomId) return alert("فضلاً اختر القاعة.");
  if (![0,1,2,3,4].includes(dayIndex)) return alert("فضلاً اختر اليوم.");
  if (Number.isNaN(startIndex) || Number.isNaN(endIndex)) return alert("فضلاً اختر أوقات صحيحة.");
  if (!meetingOwner || !bookingType) return alert("جميع الحقول مطلوبة.");
  if (endIndex <= startIndex) return alert("وقت الانتهاء يجب أن يكون بعد وقت البدء.");

  const roomBookingsRef = ref(database, `rooms/${roomId}/bookings`);

  runTransaction(roomBookingsRef, currentData => {
    const data = currentData ? normalizeRoomBookings(currentData) : initEmptyBookings();
    for (let i = startIndex; i < endIndex; i++) {
      if (data[dayIndex][i] !== null) return; // تعارض
    }
    const entry = { type: bookingType, owner: meetingOwner };
    for (let i = startIndex; i < endIndex; i++) data[dayIndex][i] = entry;
    return data;
  }).then(result => {
    if (result?.committed) {
      roomsBookings[roomId] = normalizeRoomBookings(result.snapshot.val());
      activeRoomId = roomId;
      localStorage.setItem(LAST_ROOM_KEY, activeRoomId);
      renderAllRooms();
      lastBooking = { roomId, day: dayIndex, from: startIndex, to: endIndex };
      alert("تم الحجز بنجاح! يمكنك التراجع عنه بالضغط على زر التراجع.");
      document.getElementById("meetingOwner").value = "";
    } else {
      alert("تعارض في الفترة المطلوبة.");
    }
  }).catch(console.error);
}

/******************************************
 * 9) التراجع
 ******************************************/
function undoBooking() {
  if (!lastBooking) return alert("لا يوجد حجز حديث للتراجع عنه.");
  const { roomId, day, from, to } = lastBooking;
  const roomBookingsRef = ref(database, `rooms/${roomId}/bookings`);

  runTransaction(roomBookingsRef, currentData => {
    if (!currentData) return;
    const data = normalizeRoomBookings(currentData);
    for (let i = from; i < to; i++) data[day][i] = null;
    return data;
  }).then(result => {
    if (result?.committed) {
      roomsBookings[roomId] = normalizeRoomBookings(result.snapshot.val());
      renderAllRooms();
      lastBooking = null;
      alert("تم التراجع عن آخر حجز.");
    } else {
      alert("لم يتم التراجع، حاول مرة أخرى.");
    }
  }).catch(console.error);
}

/******************************************
 * 10) حذف بالنقر الثلاثي
 ******************************************/
function handleSecretDelete(td) {
  const roomId = td.dataset.room;
  const day    = Number(td.dataset.day);
  const start  = Number(td.dataset.start);
  const span   = Number(td.dataset.span);
  const end    = start + span;

  if (!promptAdminCode("لحذف هذا الحجز أدخل الرمز:")) return;

  const roomBookingsRef = ref(database, `rooms/${roomId}/bookings`);
  runTransaction(roomBookingsRef, currentData => {
    if (!currentData) return;
    const data = normalizeRoomBookings(currentData);
    for (let i = start; i < end; i++) data[day][i] = null;
    return data;
  }).then(result => {
    if (result?.committed) {
      roomsBookings[roomId] = normalizeRoomBookings(result.snapshot.val());
      renderAllRooms();
      alert("تم حذف الحجز.");
    } else {
      alert("تعذر الحذف، حاول لاحقاً.");
    }
  }).catch(console.error);
}

/******************************************
 * 11) تفريغ كامل
 ******************************************/
function clearSchedule() {
  if (!promptAdminCode("لتفريغ جميع الجداول أدخل الرمز:")) return;
  Promise.all(
    rooms.map(r => set(ref(database, `rooms/${r.id}/bookings`), initEmptyBookings()))
  ).then(() => {
    rooms.forEach(r => roomsBookings[r.id] = initEmptyBookings());
    renderAllRooms();
    alert("تم تفريغ جميع الجداول بنجاح!");
  }).catch(e => {
    console.error("خطأ أثناء التفريغ:", e);
    alert("حدث خطأ أثناء التفريغ. حاول مرة أخرى.");
  });
}

/******************************************
 * 12) كشف دوال
 ******************************************/
window.bookSlot         = bookSlot;
window.undoBooking      = undoBooking;
window.clearSchedule    = clearSchedule;

/******************************************
 * 13) تفريغ تلقائي السبت (توقيت الرياض) + تنظيف التوست القديم
 ******************************************/
document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll(".toast").forEach(t => t.remove());

  const footer = document.getElementById("hidden-footer");
  if (footer) {
    footer.style.cursor = "default";
    footer.addEventListener("dblclick", clearSchedule);
  }

  const now = DateTime.now().setZone('Asia/Riyadh');
  if (now.weekday === 6) {
    Promise.all(
      rooms.map(r => set(ref(database, `rooms/${r.id}/bookings`), initEmptyBookings()))
    ).then(() => {
      rooms.forEach(r => roomsBookings[r.id] = initEmptyBookings());
      renderAllRooms();
      console.log("تم التفريغ التلقائي (السبت) بتوقيت الرياض");
    }).catch(console.error);
  }
});
