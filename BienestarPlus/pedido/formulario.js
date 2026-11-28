/* ============================================================
   Bienestar+ · Formulario de pedido (iframe)
   - Validación completa en el iframe.
   - Comunicación con la página principal vía postMessage.
   - Valida los datos antes de abrir WhatsApp desde la acción del usuario.
   - El cliente siempre revisa el mensaje y pulsa «Enviar» en WhatsApp.
   ============================================================ */
(function () {
  "use strict";

  var PRODUCT_NAME = "Masajeador Cervical Efecto Manos Reales";
  /* Referencia interna: NO se muestra en el formulario; solo va en el mensaje. */
  var PRODUCT_REF = "ES33392";
  var PRICE_CENTS = 3799; // 37,99 € — precio oficial actualizado
  var MIN_QTY = 1;
  var MAX_QTY = 5;
  var WA_NUMBER = "244959357327";

  /* Tipo de entrega — mismo valor que src/lib/order.ts (PRIORITY_DELIVERY_CENTS). */
  var PRIORITY_DELIVERY_CENTS = 199; // 1,99 € — entrega prioritaria
  var DELIVERY_IDS = ["gratuita", "prioritaria"];
  var RESTRICTED_POSTAL_PREFIXES = ["35", "38", "51", "52"];
  var POSTAL_PREFIX_BY_PROVINCE = {"Álava":"01","Albacete":"02","Alicante":"03","Almería":"04","Ávila":"05","Badajoz":"06","Illes Balears":"07","Barcelona":"08","Burgos":"09","Cáceres":"10","Cádiz":"11","Castellón":"12","Ciudad Real":"13","Córdoba":"14","A Coruña":"15","Cuenca":"16","Girona":"17","Granada":"18","Guadalajara":"19","Gipuzkoa":"20","Huelva":"21","Huesca":"22","Jaén":"23","León":"24","Lleida":"25","La Rioja":"26","Lugo":"27","Madrid":"28","Málaga":"29","Murcia":"30","Navarra":"31","Ourense":"32","Asturias":"33","Palencia":"34","Pontevedra":"36","Salamanca":"37","Cantabria":"39","Segovia":"40","Sevilla":"41","Soria":"42","Tarragona":"43","Teruel":"44","Toledo":"45","Valencia":"46","Valladolid":"47","Bizkaia":"48","Zamora":"49","Zaragoza":"50"};

  function deliveryCents(entrega) {
    return entrega === "prioritaria" ? PRIORITY_DELIVERY_CENTS : 0;
  }

  function isPriceCents(n) {
    return typeof n === "number" && isFinite(n) && Math.floor(n) === n && n >= 0 && n <= 1000000;
  }

  function deliveryLabel(entrega) {
    return entrega === "prioritaria" ? "Prioritaria" : "Gratuita";
  }

  var PROVINCES = [
    "A Coruña", "Álava", "Albacete", "Alicante", "Almería", "Asturias", "Ávila",
    "Badajoz", "Illes Balears", "Barcelona", "Burgos", "Cáceres", "Cádiz", "Cantabria",
    "Castellón", "Ciudad Real", "Córdoba", "Cuenca", "Girona", "Granada", "Guadalajara",
    "Gipuzkoa", "Huelva", "Huesca", "Jaén", "La Rioja", "León", "Lleida", "Lugo",
    "Madrid", "Málaga", "Murcia", "Navarra", "Ourense", "Palencia", "Pontevedra",
    "Salamanca", "Segovia", "Sevilla", "Soria", "Tarragona", "Teruel", "Toledo",
    "Valencia", "Valladolid", "Bizkaia", "Zamora", "Zaragoza"
  ];

  function formatEUR(cents) {
    return (cents / 100).toLocaleString("es-ES", { style: "currency", currency: "EUR" });
  }

  function normalizePhone(raw) {
    return String(raw || "")
      .replace(/[\s.\-()]/g, "")
      .replace(/^(\+34|0034)/, "");
  }

  /* Móviles españoles: nueve dígitos que empiezan por 6 o 7 (prefijo +34 fijo). */
  function isValidSpanishPhone(raw) {
    return /^[67]\d{8}$/.test(normalizePhone(raw));
  }

  /* "+34 612 345 678" — formato del mensaje de WhatsApp. */
  function formatSpanishPhone(raw) {
    var d = normalizePhone(raw);
    if (!/^\d{9}$/.test(d)) return ("+34 " + d).trim();
    return "+34 " + d.slice(0, 3) + " " + d.slice(3, 6) + " " + d.slice(6);
  }

  /* Deja solo los 9 dígitos nacionales. Si se pega o escribe el prefijo
     (+34 / 0034 / 34) delante de un número completo, se elimina. */
  function sanitizePhoneDigits(raw) {
    var d = String(raw || "").replace(/\D/g, "");
    if (d.length > 9) {
      if (d.indexOf("0034") === 0) d = d.slice(4);
      else if (d.indexOf("34") === 0) d = d.slice(2);
    }
    return d.slice(0, 9);
  }

  /* "612345678" → "612 345 678" (para mostrar en el campo). */
  function groupPhone(d) {
    return [d.slice(0, 3), d.slice(3, 6), d.slice(6, 9)]
      .filter(function (s) { return s.length > 0; })
      .join(" ");
  }

  function postalCodeError(raw, provincia) {
    var cp = String(raw || "").trim();
    if (!/^\d{5}$/.test(cp)) return "Introduce un código postal válido de 5 dígitos.";
    if (RESTRICTED_POSTAL_PREFIXES.indexOf(cp.slice(0, 2)) !== -1) {
      return "No realizamos envíos a Canarias, Ceuta ni Melilla. Comprueba tu código postal: actualmente no podemos entregar pedidos en estas zonas.";
    }
    if (provincia && POSTAL_PREFIX_BY_PROVINCE[provincia] && cp.slice(0, 2) !== POSTAL_PREFIX_BY_PROVINCE[provincia]) {
      return "El código postal no corresponde a la provincia seleccionada. Comprueba ambos datos.";
    }
    return "";
  }

  function isValidPostalCode(raw) {
    var cp = String(raw || "").trim();
    return /^(0[1-9]|[1-4]\d|5[0-2])\d{3}$/.test(cp) && RESTRICTED_POSTAL_PREFIXES.indexOf(cp.slice(0, 2)) === -1;
  }

  function clampQty(q) {
    var n = Math.round(Number(q));
    if (!isFinite(n)) return MIN_QTY;
    return Math.min(MAX_QTY, Math.max(MIN_QTY, n));
  }

  function validateOrder(data) {
    var errors = {};
    var nombre = String(data.nombre == null ? "" : data.nombre).trim();
    var telefono = String(data.telefono == null ? "" : data.telefono).trim();
    var cp = String(data.codigoPostal == null ? "" : data.codigoPostal).trim();
    var provincia = String(data.provincia == null ? "" : data.provincia).trim();
    var ciudad = String(data.ciudad == null ? "" : data.ciudad).trim();
    var direccion = String(data.direccion == null ? "" : data.direccion).trim();
    var cantidad = Number(data.cantidad);

    if (nombre.length < 3) errors.nombre = "Escribe tu nombre y apellidos (mínimo 3 caracteres).";
    if (!isValidSpanishPhone(telefono)) errors.telefono = "Introduce un móvil español válido de 9 dígitos que empiece por 6 o 7.";
    var cpError = postalCodeError(cp, provincia);
    if (cpError) errors.codigoPostal = cpError;
    if (!provincia || PROVINCES.indexOf(provincia) === -1) errors.provincia = "Selecciona tu provincia.";
    if (ciudad.length < 2) errors.ciudad = "Indica tu ciudad o municipio.";
    if (direccion.length < 6) errors.direccion = "Indica la dirección completa (calle, número…).";
    if (!Number.isInteger(cantidad) || cantidad < MIN_QTY || cantidad > MAX_QTY) errors.cantidad = "La cantidad debe estar entre " + MIN_QTY + " y " + MAX_QTY + ".";
    if (DELIVERY_IDS.indexOf(String(data.entrega == null ? "" : data.entrega)) === -1) errors.entrega = "Elige el tipo de entrega.";
    return errors;
  }

  /* Total = productos + entrega (0 € si es gratuita). */
  function totalCents(qty, entrega) {
    return PRICE_CENTS * clampQty(qty) + deliveryCents(entrega);
  }

  /* Mensaje idéntico al que reconstruye la página principal (paridad verificada en tests). */
  function buildWhatsAppText(data) {
    var qty = clampQty(data.cantidad);
    var lines = [
      "*NUEVO PEDIDO — Bienestar+*",
      "",
      "*Referencia:* " + PRODUCT_REF,
      "*Producto:* " + PRODUCT_NAME,
      "*Precio unitario:* " + formatEUR(PRICE_CENTS),
      "*Cantidad:* " + qty,
      "*Entrega:* " + deliveryLabel(data.entrega),
      "*Total:* " + formatEUR(totalCents(qty, data.entrega)),
      "",
      "*Datos de entrega*",
      "Nombre: " + String(data.nombre).trim(),
      "Teléfono: " + formatSpanishPhone(data.telefono),
      "Dirección: " + String(data.direccion).trim()
    ];
    if (data.piso && String(data.piso).trim()) lines.push("Piso / Puerta: " + String(data.piso).trim());
    lines.push("Código postal: " + String(data.codigoPostal).trim());
    lines.push("Ciudad / Municipio: " + String(data.ciudad).trim());
    lines.push("Provincia: " + String(data.provincia).trim());
    lines.push("");
    lines.push("Forma de pago: CONTRA REEMBOLSO (pago al recibir el pedido).", "Pedido enviado desde la web; quedo a la espera de confirmar disponibilidad y entrega. ¡Gracias!");
    return lines.join("\n");
  }

  function buildWhatsAppUrl(data) {
    return "https://wa.me/" + WA_NUMBER + "?text=" + encodeURIComponent(buildWhatsAppText(data));
  }

  var api = {
    PRODUCT_NAME: PRODUCT_NAME,
    PRODUCT_REF: PRODUCT_REF,
    PRICE_CENTS: PRICE_CENTS,
    PRIORITY_DELIVERY_CENTS: PRIORITY_DELIVERY_CENTS,
    DELIVERY_IDS: DELIVERY_IDS,
    deliveryCents: deliveryCents,
    totalCents: totalCents,
    MIN_QTY: MIN_QTY,
    MAX_QTY: MAX_QTY,
    WHATSAPP_NUMBER: WA_NUMBER,
    PROVINCES: PROVINCES,
    formatEUR: formatEUR,
    normalizePhone: normalizePhone,
    isValidSpanishPhone: isValidSpanishPhone,
    formatSpanishPhone: formatSpanishPhone,
    sanitizePhoneDigits: sanitizePhoneDigits,
    groupPhone: groupPhone,
    isValidPostalCode: isValidPostalCode,
    postalCodeError: postalCodeError,
    clampQty: clampQty,
    validateOrder: validateOrder,
    buildWhatsAppText: buildWhatsAppText,
    buildWhatsAppUrl: buildWhatsAppUrl
  };

  /* Exportable para pruebas en Node (no afecta al navegador). */
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }

  if (typeof document === "undefined") return;

  /* ================= wiring del DOM ================= */
  var qty = MIN_QTY;
  var FIELDS = ["nombre", "telefono", "provincia", "direccion", "piso", "codigoPostal", "ciudad"];

  function $(id) { return document.getElementById(id); }

  function selectedDelivery() {
    var checked = document.querySelector('input[name="entrega"]:checked');
    return checked ? checked.value : "";
  }

  /* Dibuja el contorno SVG con las dimensiones reales de la tarjeta.
     Evita deformaciones cuando cambia el tamaño del iframe. */
  function fitPriorityBorder() {
    var svg = document.querySelector(".delivery-border");
    var rect = svg && svg.querySelector(".delivery-border__path");
    var card = svg && svg.closest(".delivery-opt");
    if (!svg || !rect || !card) return;

    function update() {
      var bounds = card.getBoundingClientRect();
      var width = Math.max(0, bounds.width);
      var height = Math.max(0, bounds.height);
      if (!width || !height) return;
      svg.setAttribute("viewBox", "0 0 " + width + " " + height);
      rect.setAttribute("x", "1");
      rect.setAttribute("y", "1");
      rect.setAttribute("width", String(Math.max(0, width - 2)));
      rect.setAttribute("height", String(Math.max(0, height - 2)));
      rect.setAttribute("rx", "14");
      rect.setAttribute("ry", "14");
    }

    update();
    if (typeof ResizeObserver !== "undefined") {
      var observer = new ResizeObserver(update);
      observer.observe(card);
    } else {
      window.addEventListener("resize", update, { passive: true });
    }
  }
  fitPriorityBorder();

  function renderPrices() {
    var entrega = selectedDelivery();
    var ship = deliveryCents(entrega);
    $("qty-value").textContent = String(qty);
    $("sum-qty").textContent = String(qty);
    $("unit-price").textContent = formatEUR(PRICE_CENTS);
    $("sum-unit").textContent = formatEUR(PRICE_CENTS);
    $("priority-price").textContent = "+" + formatEUR(PRIORITY_DELIVERY_CENTS);
    var sumShip = $("sum-ship");
    sumShip.textContent = ship > 0 ? formatEUR(ship) : "Gratis";
    sumShip.classList.toggle("free", ship === 0);
    $("sum-ship-label").textContent = entrega === "prioritaria" ? "Entrega prioritaria" : "Entrega gratuita";
    $("sum-total").textContent = formatEUR(totalCents(qty, entrega));
    $("qty-minus").disabled = qty <= MIN_QTY;
    $("qty-plus").disabled = qty >= MAX_QTY;

    var opts = document.querySelectorAll(".delivery-opt");
    for (var i = 0; i < opts.length; i++) {
      var input = opts[i].querySelector("input");
      opts[i].classList.toggle("is-selected", !!(input && input.checked));
    }
  }

  function setQty(q) {
    qty = clampQty(q);
    renderPrices();
    clearError("cantidad");
  }

  function fieldWrap(name) {
    return document.querySelector('[data-field="' + name + '"]');
  }

  function showError(name, msg) {
    var wrap = fieldWrap(name);
    var err = $("err-" + name);
    if (err) { err.textContent = msg; err.style.display = "block"; }
    if (wrap) wrap.classList.add("invalid");
    var input = $(name);
    if (input) input.setAttribute("aria-invalid", "true");
  }

  function clearError(name) {
    var wrap = fieldWrap(name);
    var err = $("err-" + name);
    if (err) { err.textContent = ""; err.style.display = name === "cantidad" ? "none" : ""; }
    if (wrap) wrap.classList.remove("invalid");
    var input = $(name);
    if (input) input.removeAttribute("aria-invalid");
  }

  function renderErrors(errors) {
    FIELDS.concat(["cantidad", "entrega"]).forEach(clearError);
    var keys = Object.keys(errors);
    keys.forEach(function (k) { showError(k, errors[k]); });
    if (keys.length) {
      var first = $(keys[0]) || document.querySelector('[data-field="' + keys[0] + '"] input');
      if (first) {
        first.scrollIntoView({ behavior: "smooth", block: "center" });
        first.focus({ preventScroll: true });
      }
    }
  }

  function collect() {
    return {
      nombre: $("nombre").value,
      telefono: "+34 " + sanitizePhoneDigits($("telefono").value),
      direccion: $("direccion").value,
      piso: $("piso").value,
      codigoPostal: $("codigoPostal").value,
      ciudad: $("ciudad").value,
      provincia: $("provincia").value,
      cantidad: qty,
      entrega: selectedDelivery()
    };
  }

  function init() {
    /* provincias */
    var sel = $("provincia");
    PROVINCES.forEach(function (p) {
      var opt = document.createElement("option");
      opt.value = p;
      opt.textContent = p;
      sel.appendChild(opt);
    });

    renderPrices();
    $("qty-minus").addEventListener("click", function () { setQty(qty - 1); });
    $("qty-plus").addEventListener("click", function () { setQty(qty + 1); });

    /* tipo de entrega: gratuita por defecto; prioritaria suma su coste al total */
    var deliveryInputs = document.querySelectorAll('input[name="entrega"]');
    for (var di = 0; di < deliveryInputs.length; di++) {
      deliveryInputs[di].addEventListener("change", function () {
        clearError("entrega");
        renderPrices();
      });
    }

    /* teléfono: solo dígitos, máx. 9, agrupado "612 345 678", prefijo +34 fijo */
    var tel = $("telefono");
    var telGroup = $("phone-group");
    tel.addEventListener("input", function () {
      var raw = tel.value;
      var caret = tel.selectionStart == null ? raw.length : tel.selectionStart;
      var rawDigits = raw.replace(/\D/g, "");
      var prefixLen = 0;
      if (rawDigits.length > 9) {
        prefixLen = rawDigits.indexOf("0034") === 0 ? 4 : (rawDigits.indexOf("34") === 0 ? 2 : 0);
      }
      var d = sanitizePhoneDigits(raw);
      var digitsBefore = raw.slice(0, caret).replace(/\D/g, "").length - prefixLen;
      digitsBefore = Math.max(0, Math.min(d.length, digitsBefore));
      var formatted = groupPhone(d);

      if (formatted !== raw) {
        tel.value = formatted;
        if (document.activeElement === tel) {
          var pos = 0;
          var seen = 0;
          while (pos < formatted.length && seen < digitsBefore) {
            if (/\d/.test(formatted.charAt(pos))) seen++;
            pos++;
          }
          try { tel.setSelectionRange(pos, pos); } catch (err) { /* algunos navegadores no lo permiten */ }
        }
      }
      telGroup.classList.toggle("is-valid", isValidSpanishPhone(d));
    });

    /* validación al salir del campo + limpiar error al escribir */
    FIELDS.forEach(function (name) {
      var input = $(name);
      if (!input) return;
      input.addEventListener("input", function () { clearError(name); });
      input.addEventListener("blur", function () {
        var data = collect();
        var errs = validateOrder(data);
        if (errs[name]) showError(name, errs[name]);
      });
    });

    /* Envío: validar, abrir WhatsApp directamente desde el clic y avisar a la página principal. */
    $("order-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var data = collect();
      var errors = validateOrder(data);
      renderErrors(errors);
      if (Object.keys(errors).length > 0) return;

      var btn = $("submit-btn");
      var label = $("submit-label");
      btn.disabled = true;
      label.textContent = "Abriendo WhatsApp…";
      window.setTimeout(function () {
        btn.disabled = false;
        label.textContent = "Continuar por WhatsApp";
      }, 1800);

      var waUrl = buildWhatsAppUrl(data);
      var waWindow = window.open(waUrl, "_blank");
      if (waWindow) {
        try { waWindow.opener = null; } catch (ignore) {}
        window.parent.postMessage(
          { source: "bienestar-form", type: "submit", payload: data },
          "*"
        );
      } else {
        var fallback = $("wa-fallback");
        if (fallback) {
          fallback.href = waUrl;
          fallback.hidden = false;
          fallback.focus();
        }
        btn.disabled = false;
        label.textContent = "Abrir WhatsApp";
      }
    });

    /* Recibir la configuración y los posibles errores de la página principal. */
    window.addEventListener("message", function (e) {
      if (e.origin !== window.location.origin) return;
      var msg = e.data;
      if (!msg || msg.source !== "bienestar-main") return;
      if (msg.type === "init" && msg.payload) {
        var p = msg.payload;
        /* Los precios de la página principal mandan: así el formulario muestra
           siempre los mismos importes (p. ej. entrega prioritaria 1,99 €). */
        if (isPriceCents(p.priceCents)) PRICE_CENTS = p.priceCents;
        if (isPriceCents(p.priorityCents)) PRIORITY_DELIVERY_CENTS = p.priorityCents;
        if (p.product) $("qty-product").textContent = p.product;
        setQty(p.qty != null ? p.qty : qty);
      }
      if (msg.type === "errors" && msg.payload) {
        renderErrors(msg.payload);
      }
    });

    /* Ajusta la altura del iframe al contenido para que el formulario se vea completo. */
    function sendHeight() {
      var wrap = document.querySelector(".wrap");
      var b = wrap && wrap.getBoundingClientRect ? wrap.getBoundingClientRect() : null;
      var h = b && b.height > 0
        ? b.height + 40 /* padding vertical de la página */
        : Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0);
      h = Math.ceil(h);
      if (h > 0) window.parent.postMessage({ source: "bienestar-form", type: "height", height: h }, "*");
    }
    var ro = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(sendHeight);
      ro.observe(document.documentElement);
    }
    window.addEventListener("resize", sendHeight);
    window.addEventListener("orientationchange", sendHeight);
    window.addEventListener("load", sendHeight);
    /* fuentes y recursos pueden cambiar la altura tras el primer cálculo */
    window.setTimeout(sendHeight, 150);
    window.setTimeout(sendHeight, 400);
    window.setTimeout(sendHeight, 1000);
    sendHeight();

    /* avisar de que estamos listos */
    window.parent.postMessage({ source: "bienestar-form", type: "ready" }, "*");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
