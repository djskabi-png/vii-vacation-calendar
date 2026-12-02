"use client";
import { WhatsAppIcon } from "./whatsapp-icon";
import { useContactVisibility } from "./world-availability-provider";

import Link from "next/link";
import { ModernDateInput } from "../components/modern-date-input";
import { FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSiteLanguage, type SiteLanguage } from "../i18n/locale-provider";
import { trackWhatsAppHandoff, trackWhatsAppLeadSaved } from "../lib/analytics";
import { useAccountAccess } from "./account-access";
import { absoluteUrl } from "../lib/public-url";
import { whatsappMessageDate } from "../lib/whatsapp-message-date";
import { supplierWhatsAppNumber } from "../lib/supplier-contact";

type Copy = {
  button: string;
  appName: string;
  conversationWith: (placeName: string) => string;
  previewMessage: string;
  previewStatus: string;
  eyebrow: string;
  title: string;
  description: string;
  name: string;
  phone: string;
  date: string;
  checkout: string;
  guests: string;
  guestsHint: string;
  privacyPrefix: string;
  privacyLink: string;
  submit: string;
  submitting: string;
  close: string;
  errorTitle: string;
  errorBody: string;
  messageIntro: (placeName: string) => string;
  messageName: string;
  messagePhone: string;
  messageDate: string;
  messageCheckout: string;
  messageGuests: string;
  messageService: string;
  messageReference: string;
  messageOutro: string;
};

const copy: Record<SiteLanguage, Copy> = {
  he: {
    button: "\u05e4\u05e0\u05d9\u05d9\u05d4 \u05d1\u05d5\u05d5\u05d0\u05d8\u05e1\u05d0\u05e4",
    appName: "\u05d5\u05d5\u05d0\u05d8\u05e1\u05d0\u05e4",
    conversationWith: (placeName) => `\u05e9\u05d9\u05d7\u05d4 \u05e2\u05dd ${placeName}`,
    previewMessage: "\u05e9\u05dc\u05d5\u05dd, \u05d0\u05e9\u05de\u05d7 \u05dc\u05d1\u05d3\u05d5\u05e7 \u05d6\u05de\u05d9\u05e0\u05d5\u05ea \u05d5\u05dc\u05e9\u05de\u05d5\u05e2 \u05e4\u05e8\u05d8\u05d9\u05dd.",
    previewStatus: "\u05d4\u05d4\u05d5\u05d3\u05e2\u05d4 \u05ea\u05d9\u05e4\u05ea\u05d7 \u05de\u05d9\u05d9\u05d3 \u05d1\u05d0\u05e4\u05dc\u05d9\u05e7\u05e6\u05d9\u05d9\u05ea WhatsApp",
    eyebrow: "\u05e4\u05e0\u05d9\u05d9\u05d4 \u05de\u05ea\u05d5\u05e2\u05d3\u05ea \u05dc\u05de\u05e7\u05d5\u05dd",
    title: "\u05e4\u05e8\u05d8\u05d9\u05dd \u05dc\u05e4\u05ea\u05d9\u05d7\u05ea \u05e9\u05d9\u05d7\u05d4",
    description: "\u05d4\u05e9\u05d9\u05d7\u05d4 \u05ea\u05d9\u05e4\u05ea\u05d7 \u05de\u05d9\u05d9\u05d3. \u05d0\u05ea \u05e4\u05e8\u05d8\u05d9 \u05d4\u05e4\u05e0\u05d9\u05d9\u05d4 \u05e0\u05e9\u05de\u05d5\u05e8 \u05d1\u05e8\u05e7\u05e2 \u05dc\u05e6\u05d5\u05e8\u05da \u05d8\u05d9\u05e4\u05d5\u05dc \u05d5\u05de\u05e2\u05e7\u05d1.",
    name: "\u05e9\u05dd \u05de\u05dc\u05d0",
    phone: "\u05d8\u05dc\u05e4\u05d5\u05df",
    date: "\u05ea\u05d0\u05e8\u05d9\u05da \u05de\u05d1\u05d5\u05e7\u05e9",
    checkout: "\u05e6\u05f3\u05e7-\u05d0\u05d0\u05d5\u05d8",
    guests: "\u05db\u05de\u05d5\u05ea \u05d0\u05d5\u05e8\u05d7\u05d9\u05dd, \u05dc\u05d0 \u05d7\u05d5\u05d1\u05d4",
    guestsHint: "\u05d0\u05e4\u05e9\u05e8 \u05dc\u05d4\u05e9\u05d0\u05d9\u05e8 \u05e8\u05d9\u05e7",
    privacyPrefix: "\u05d1\u05dc\u05d7\u05d9\u05e6\u05d4 \u05e2\u05dc \u05d4\u05db\u05e4\u05ea\u05d5\u05e8 \u05d4\u05e4\u05e8\u05d8\u05d9\u05dd \u05d9\u05d9\u05e9\u05de\u05e8\u05d5 \u05dc\u05e6\u05d5\u05e8\u05da \u05d8\u05d9\u05e4\u05d5\u05dc \u05d1\u05e4\u05e0\u05d9\u05d9\u05d4, \u05d1\u05d4\u05ea\u05d0\u05dd \u05dc",
    privacyLink: "\u05de\u05d3\u05d9\u05e0\u05d9\u05d5\u05ea \u05d4\u05e4\u05e8\u05d8\u05d9\u05d5\u05ea",
    submit: "\u05e9\u05de\u05d9\u05e8\u05ea \u05d4\u05e4\u05e8\u05d8\u05d9\u05dd \u05d5\u05e4\u05ea\u05d9\u05d7\u05ea \u05e9\u05d9\u05d7\u05d4",
    submitting: "\u05e4\u05d5\u05ea\u05d7\u05d9\u05dd \u05d0\u05ea WhatsApp...",
    close: "\u05e1\u05d2\u05d9\u05e8\u05ea \u05d7\u05dc\u05d5\u05df \u05d4\u05e4\u05e0\u05d9\u05d9\u05d4",
    errorTitle: "\u05dc\u05d0 \u05e0\u05de\u05e6\u05d0 \u05de\u05e1\u05e4\u05e8 WhatsApp \u05ea\u05e7\u05d9\u05df",
    errorBody: "\u05dc\u05d0 \u05e0\u05d9\u05ea\u05df \u05dc\u05e4\u05ea\u05d5\u05d7 \u05e9\u05d9\u05d7\u05d4 \u05db\u05e8\u05d2\u05e2. \u05d0\u05e4\u05e9\u05e8 \u05dc\u05e1\u05d2\u05d5\u05e8 \u05d5\u05dc\u05d4\u05e9\u05ea\u05de\u05e9 \u05d1\u05db\u05e4\u05ea\u05d5\u05e8 \u05d4\u05d8\u05dc\u05e4\u05d5\u05df.",
    messageIntro: (placeName) => `\u05e9\u05dc\u05d5\u05dd ${placeName}, \u05d4\u05d2\u05e2\u05ea\u05d9 \u05d3\u05e8\u05da \u05d0\u05ea\u05e8 V \u05d5\u05d0\u05e9\u05de\u05d7 \u05dc\u05d1\u05d3\u05d5\u05e7 \u05d6\u05de\u05d9\u05e0\u05d5\u05ea.`,
    messageName: "\u05e9\u05dd \u05de\u05dc\u05d0",
    messagePhone: "\u05d8\u05dc\u05e4\u05d5\u05df",
    messageDate: "\u05ea\u05d0\u05e8\u05d9\u05da \u05de\u05d1\u05d5\u05e7\u05e9",
    messageCheckout: "\u05e6\u05f3\u05e7-\u05d0\u05d0\u05d5\u05d8",
    messageGuests: "\u05db\u05de\u05d5\u05ea \u05d0\u05d5\u05e8\u05d7\u05d9\u05dd",
    messageService: "\u05e9\u05d9\u05e8\u05d5\u05ea \u05de\u05d1\u05d5\u05e7\u05e9",
    messageReference: "\u05de\u05d6\u05d4\u05d4 \u05e4\u05e0\u05d9\u05d9\u05d4",
    messageOutro: "\u05d0\u05e9\u05de\u05d7 \u05dc\u05e7\u05d1\u05dc \u05e4\u05e8\u05d8\u05d9\u05dd.",
  },
  en: {
    appName: "WhatsApp", conversationWith: (placeName) => `Chat with ${placeName}`, previewMessage: "Hello, I would like to check availability and receive more details.", previewStatus: "The message will open immediately in WhatsApp",
    button: "WhatsApp enquiry", eyebrow: "A tracked enquiry to the business", title: "Details to start the chat", description: "The chat opens immediately while we save the enquiry in the background for follow-up.", name: "Full name", phone: "Phone", date: "Check-in", checkout: "Check-out", guests: "Number of guests, optional", guestsHint: "You can leave this blank", privacyPrefix: "By submitting, your details will be saved to handle this enquiry under the", privacyLink: "privacy policy", submit: "Open WhatsApp", submitting: "Opening WhatsApp...", close: "Close enquiry dialog", errorTitle: "No valid WhatsApp number was found", errorBody: "The chat cannot be opened right now. Please use the phone button instead.", messageIntro: (placeName) => `Hello ${placeName}, I came through the V website and would like to check availability.`, messageName: "Full name", messagePhone: "Phone", messageDate: "Check-in", messageCheckout: "Check-out", messageGuests: "Guests", messageService: "Requested service", messageReference: "Enquiry reference", messageOutro: "I would be happy to receive more information.",
  },
  ru: {
    appName: "WhatsApp", conversationWith: (placeName) => `Чат с ${placeName}`, previewMessage: "Здравствуйте, хочу уточнить наличие мест и получить подробности.", previewStatus: "Сообщение откроется после сохранения данных",
    button: "Запрос в WhatsApp", eyebrow: "Отслеживаемый запрос объекту", title: "Заполните данные и начните разговор", description: "Мы сохраняем запрос до перехода в WhatsApp, чтобы объект и наша команда могли его обработать.", name: "Имя и фамилия", phone: "Телефон", date: "Заезд", checkout: "Выезд", guests: "Количество гостей, необязательно", guestsHint: "Поле можно оставить пустым", privacyPrefix: "Отправляя данные, вы соглашаетесь на их сохранение для обработки запроса согласно", privacyLink: "политике конфиденциальности", submit: "Сохранить данные и открыть чат", submitting: "Сохраняем запрос...", close: "Закрыть окно запроса", errorTitle: "Данные пока не сохранены", errorBody: "WhatsApp не был открыт. Проверьте соединение и попробуйте снова.", messageIntro: (placeName) => `Здравствуйте, ${placeName}. Я пришёл с сайта V и хочу уточнить наличие мест.`, messageName: "Имя", messagePhone: "Телефон", messageDate: "Заезд", messageCheckout: "Выезд", messageGuests: "Гости", messageService: "Услуга", messageReference: "Номер запроса", messageOutro: "Буду рад получить подробную информацию.",
  },
  fr: {
    appName: "WhatsApp", conversationWith: (placeName) => `Discussion avec ${placeName}`, previewMessage: "Bonjour, je souhaite vérifier les disponibilités et recevoir plus de détails.", previewStatus: "Le message sera ouvert après enregistrement de vos coordonnées",
    button: "Demande par WhatsApp", eyebrow: "Une demande suivie auprès de l'établissement", title: "Renseignez vos coordonnées et démarrez la conversation", description: "Nous enregistrons la demande avant d'ouvrir WhatsApp afin que l'établissement et notre équipe puissent la suivre.", name: "Nom complet", phone: "Téléphone", date: "Arrivée", checkout: "Départ", guests: "Nombre de personnes, facultatif", guestsHint: "Vous pouvez laisser ce champ vide", privacyPrefix: "En envoyant vos coordonnées, vous acceptez leur enregistrement pour traiter cette demande selon la", privacyLink: "politique de confidentialité", submit: "Enregistrer les coordonnées et ouvrir la discussion", submitting: "Enregistrement de la demande...", close: "Fermer la fenêtre de demande", errorTitle: "Vos informations ne sont pas encore enregistrées", errorBody: "WhatsApp n'a pas été ouvert. Vérifiez votre connexion et réessayez.", messageIntro: (placeName) => `Bonjour ${placeName}, je viens du site V et je souhaite vérifier les disponibilités.`, messageName: "Nom complet", messagePhone: "Téléphone", messageDate: "Arrivée", messageCheckout: "Départ", messageGuests: "Personnes", messageService: "Service souhaité", messageReference: "Référence de la demande", messageOutro: "Je souhaite recevoir plus d'informations.",
  },
};

const newTabLabel: Record<SiteLanguage, string> = {
  he: "\u05e0\u05e4\u05ea\u05d7 \u05d1\u05dc\u05e9\u05d5\u05e0\u05d9\u05ea \u05d7\u05d3\u05e9\u05d4",
  en: "opens in a new tab",
  ru: "откроется в новой вкладке",
  fr: "s’ouvre dans un nouvel onglet",
};

const dialogCopy: Record<SiteLanguage, { title: string; intro: string; optional: string; submit: string; submitting: string }> = {
  he: { title: "פנייה בוואטסאפ", intro: "רק שם וטלפון, את השאר אפשר לתאם בשיחה.", optional: "תאריכים ואורחים (לא חובה)", submit: "המשך לוואטסאפ", submitting: "פותחים את WhatsApp..." },
  en: { title: "Enquire on WhatsApp", intro: "Just your name and phone. You can arrange the rest in the chat.", optional: "Dates and guests (optional)", submit: "Continue to WhatsApp", submitting: "Saving your enquiry..." },
  ru: { title: "Связаться в WhatsApp", intro: "Только имя и телефон. Остальное можно обсудить в чате.", optional: "Даты и гости (необязательно)", submit: "Перейти в WhatsApp", submitting: "Сохраняем запрос..." },
  fr: { title: "Contacter par WhatsApp", intro: "Votre nom et votre téléphone suffisent. Le reste peut se discuter dans le chat.", optional: "Dates et voyageurs (facultatif)", submit: "Continuer sur WhatsApp", submitting: "Enregistrement en cours..." },
};

function whatsappNumber(phone: string) {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("972")) return digits;
  if (digits.startsWith("0")) return `972${digits.slice(1)}`;
  return digits;
}

export type WhatsAppLeadButtonProps = {
  world: string;
  placeId: string;
  placeName: string;
  businessPhone: string;
  serviceName?: string;
  includeServiceInMessage?: boolean;
  initialDate?: string;
  initialTill?: string;
  initialGuests?: number | string;
  buttonLabel?: string;
  buttonClassName?: string;
};

export function WhatsAppLeadButton(props: WhatsAppLeadButtonProps) {
  const { whatsapp } = useContactVisibility(props.world, props.placeId);
  return whatsapp ? <WhatsAppContactButton {...props} /> : null;
}

export function DirectWhatsAppLink({ world, placeId, placeName, businessPhone, initialDate, initialTill, initialGuests, buttonLabel, buttonClassName }: Omit<WhatsAppLeadButtonProps, "serviceName" | "includeServiceInMessage">) {
  const { whatsapp } = useContactVisibility(world, placeId);
  const { language, translate } = useSiteLanguage();
  const destination = supplierWhatsAppNumber(businessPhone);
  if (!whatsapp || !destination) return null;
  const labels = copy[language];
  const message = [
    labels.messageIntro(translate(placeName)),
    initialDate ? `${labels.messageDate}: ${whatsappMessageDate(initialDate)}` : "",
    initialTill ? `${labels.messageCheckout}: ${whatsappMessageDate(initialTill)}` : "",
    initialGuests ? `${labels.messageGuests}: ${initialGuests}` : "",
    labels.messageOutro,
  ].filter(Boolean).join("\n");
  return <a className={buttonClassName} href={`https://wa.me/${destination}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" onClick={() => trackWhatsAppHandoff({ world, placeId, placeName })}>
    <WhatsAppIcon /><span>{buttonLabel || labels.button}</span>
  </a>;
}

function WhatsAppContactButton({ world, placeId, placeName, businessPhone, serviceName = "", includeServiceInMessage = true, initialDate = "", initialTill = "", initialGuests = "", buttonLabel, buttonClassName = "button primary" }: WhatsAppLeadButtonProps) {
  const { language, translate } = useSiteLanguage();
  const labels = copy[language];
  const dialogLabels = dialogCopy[language];
  const localizedPlaceName = translate(placeName);
  const { account } = useAccountAccess();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<"idle" | "submitting" | "error">("idle");
  const [submissionId, setSubmissionId] = useState("");
  const stateRef = useRef(state);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => { stateRef.current = state; }, [state]);

  const closeDialog = useCallback(() => {
    if (stateRef.current === "submitting") return;
    setOpen(false);
    setState("idle");
    requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  useEffect(() => {
    if (state !== "error") return;
    requestAnimationFrame(() => {
      errorRef.current?.scrollIntoView({ block: "nearest" });
      errorRef.current?.focus({ preventScroll: true });
    });
  }, [state]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeDialog();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]):not([tabindex='-1']), summary, a[href]") || [])
        .filter((element) => element.getClientRects().length > 0 && (!element.closest("details:not([open])") || element.tagName === "SUMMARY"));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKeyDown);
    // Keep the keyboard closed on mobile until the visitor chooses a field.
    requestAnimationFrame(() => closeRef.current?.focus({ preventScroll: true }));
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [closeDialog, open]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (stateRef.current === "submitting") return;
    stateRef.current = "submitting";
    setState("submitting");
    const values = new FormData(event.currentTarget);
    const id = submissionId || crypto.randomUUID();
    if (!submissionId) setSubmissionId(id);
    const name = String(values.get("name") || "").trim();
    const visitorPhone = String(values.get("phone") || "").trim();
    const requestedDate = String(values.get("requested_date") || "").trim();
    const requestedTill = String(values.get("requested_till") || "").trim();
    const guests = String(values.get("guests") || "").trim();
    const message = [
      `${labels.messageName}: ${name}`,
      `${labels.messagePhone}: ${visitorPhone}`,
      requestedDate ? `${labels.messageDate}: ${requestedDate}` : "",
      requestedTill ? `${labels.messageCheckout}: ${requestedTill}` : "",
      guests ? `${labels.messageGuests}: ${guests}` : "",
      serviceName ? `${labels.messageService}: ${serviceName}` : "",
    ].filter(Boolean).join("\n");

    const destination = whatsappNumber(businessPhone);
    if (destination.length < 7) {
      stateRef.current = "error";
      setState("error");
      return;
    }

    const reference = id;
    const placeUrl = absoluteUrl(world === "vacation" || placeId.startsWith("vacation-")
      ? `/business?id=${encodeURIComponent(placeId)}${world === "events" ? "&mode=events" : ""}`
      : world === "events" ? `/events/place/${encodeURIComponent(placeId)}`
        : `/discover/place/${encodeURIComponent(placeId)}`);
    const whatsappMessage = [
      labels.messageIntro(localizedPlaceName),
      `${labels.messageName}: ${name}`,
      `${labels.messagePhone}: ${visitorPhone}`,
      requestedDate ? `${labels.messageDate}: ${whatsappMessageDate(requestedDate)}` : "",
      requestedTill ? `${labels.messageCheckout}: ${whatsappMessageDate(requestedTill)}` : "",
      guests ? `${labels.messageGuests}: ${guests}` : "",
      includeServiceInMessage && serviceName ? `${labels.messageService}: ${serviceName}` : "",
      placeUrl,
      labels.messageOutro,
    ].filter(Boolean).join("\n");
    const whatsappUrl = `https://wa.me/${destination}?text=${encodeURIComponent(whatsappMessage)}`;

    // The visitor's primary action must never depend on optional CRM persistence.
    // Open during the submit gesture so browsers do not treat it as a delayed popup.
    const whatsappWindow = window.open(whatsappUrl, "_blank");
    if (whatsappWindow) whatsappWindow.opener = null;
    else window.location.assign(whatsappUrl);
    setOpen(false);
    stateRef.current = "idle";
    setState("idle");

    try {
      const response = await fetch("/api/leads/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        body: JSON.stringify({
          submissionId: id,
          purpose: "whatsapp_enquiry",
          world,
          placeId,
          placeName,
          serviceName: serviceName || undefined,
          name,
          phone: visitorPhone,
          requestedDate,
          requestedTill: requestedTill || undefined,
          guests: guests || undefined,
          message,
          honey: values.get("company_site"),
          privacyAccepted: true,
          sourcePage: window.location.href,
          sourceChannel: "detail_whatsapp",
        }),
      });
      const result = await response.json() as { success?: boolean; reference?: string };
      if (!response.ok || !result.success) return;
      const savedReference = result.reference || reference;
      trackWhatsAppLeadSaved({ placeId, placeName, world, reference: savedReference });
      try {
        const handoff = await fetch("/api/leads/handoff", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", keepalive: true, body: JSON.stringify({ submissionId: id, reference: savedReference }) });
        if (handoff.ok) trackWhatsAppHandoff({ placeId, placeName, world, reference: savedReference });
      } catch {
        // The conversation is already open. Secondary audit failure is intentionally non-blocking.
      }
    } catch {
      // The conversation is already open. Optional lead persistence is best effort.
    }
  }

  return <>
    <button ref={triggerRef} className={`${buttonClassName} whatsapp-lead-trigger`} type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}><WhatsAppIcon /><span>{buttonLabel || labels.button}</span></button>
    {open ? createPortal(<div className="whatsapp-lead-layer" onMouseDown={(event) => event.target === event.currentTarget && closeDialog()}>
      <section ref={dialogRef} className="whatsapp-lead-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId} dir={language === "he" ? "rtl" : "ltr"}>
        <header className="whatsapp-lead-dialog__header">
          <span className="whatsapp-lead-dialog__icon" aria-hidden="true"><WhatsAppIcon /></span>
          <button ref={closeRef} className="dialog-close" type="button" onClick={closeDialog} disabled={state === "submitting"} aria-label={labels.close}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
        </header>
        <div className="whatsapp-lead-dialog__intro"><h2 id={titleId}>{dialogLabels.title}</h2><strong className="whatsapp-lead-dialog__place">{localizedPlaceName}</strong><p id={descriptionId}>{dialogLabels.intro}</p></div>
        <form onSubmit={submit} aria-busy={state === "submitting"} onInvalidCapture={(event) => { const optional = (event.target as HTMLElement).closest("details"); if (optional) optional.open = true; }}>
          <div className="whatsapp-lead-dialog__fields">
            <label>{labels.name}<input key={`name-${account?.email || "guest"}`} required name="name" autoComplete="name" minLength={2} defaultValue={account?.name || ""} /></label>
            <label>{labels.phone}<input key={`phone-${account?.email || "guest"}`} required name="phone" type="tel" inputMode="tel" autoComplete="tel" minLength={7} maxLength={20} pattern="[0-9+() -]{7,20}" defaultValue={account?.phone || ""} dir="ltr" /></label>
            <details className="whatsapp-lead-dialog__optional">
              <summary>{dialogLabels.optional}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5" /></svg></summary>
              <div className="whatsapp-lead-dialog__optional-fields">
            <ModernDateInput label={<>{labels.date}</>} name="requested_date" defaultValue={initialDate}  />
            {initialTill ? <ModernDateInput label={<>{labels.checkout}</>} name="requested_till" min={initialDate || undefined} defaultValue={initialTill}  /> : null}
            <label>{labels.guests}<input name="guests" type="number" inputMode="numeric" min="1" defaultValue={initialGuests} placeholder={labels.guestsHint} /></label>
              </div>
            </details>
            <label className="form-honey" aria-hidden="true">Company site<input name="company_site" tabIndex={-1} autoComplete="off" /></label>
            <p className="whatsapp-lead-dialog__privacy"><span>{labels.privacyPrefix} <Link href="/legal/privacy" target="_blank" rel="noopener noreferrer">{labels.privacyLink}<span className="sr-only"> ({newTabLabel[language]})</span></Link>.</span></p>
          </div>
          {state === "error" ? <div ref={errorRef} className="whatsapp-lead-dialog__error" role="alert" tabIndex={-1}><strong>{labels.errorTitle}</strong><span>{labels.errorBody}</span></div> : null}
          <footer>
            <button className="button primary booking-whatsapp" type="submit" aria-label={state === "submitting" ? dialogLabels.submitting : dialogLabels.submit} disabled={state === "submitting"}>{state === "submitting" ? <span className="whatsapp-lead-dialog__spinner" aria-hidden="true" /> : <WhatsAppIcon />}<span role="status">{state === "submitting" ? dialogLabels.submitting : dialogLabels.submit}</span></button>
          </footer>
        </form>
      </section>
    </div>, document.body) : null}
  </>;
}
