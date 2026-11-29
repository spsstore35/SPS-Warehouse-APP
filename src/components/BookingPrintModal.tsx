import { useCanSeeStock } from '../utils/stockVisibility';
import React, { useEffect, useState } from 'react';
import { Booking } from '../types/inventory';
import { getScoutFare2Meta } from '../utils/scoutFera2';
import {
  Printer,
  Download,
  Send,
  X,
  FileText,
  Factory,
  Phone,
  Mail,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';

interface BookingPrintModalProps {
  booking: Booking | null;
  isOpen: boolean;
  onClose: () => void;
  defaultDocType?: 'quotation' | 'production';
  onWhatsAppSent?: (bookingId: string) => void;
}

export const BookingPrintModal: React.FC<BookingPrintModalProps> = ({
  booking,
  isOpen,
  onClose,
  defaultDocType = 'quotation',
  onWhatsAppSent,
}) => {
  const canSeeStock = useCanSeeStock();
  const [docType, setDocType] = useState<'quotation' | 'production'>(defaultDocType);
  const previewScale = '0.75';
  // Notes are always OFF when an invoice opens. He turns them on only when he wants them.
  const [includeNotes, setIncludeNotes] = useState<boolean>(false);
  useEffect(() => {
    if (isOpen) setIncludeNotes(false);
  }, [isOpen, booking?.id]);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const handleDownloadPdfRef = React.useRef<((mode: 'save' | 'share') => void) | null>(null);
  const [pendingPdf, setPendingPdf] = useState<{ file: File; pdf: any; filename: string } | null>(null);
  useEffect(() => {
    if (!isOpen) setPendingPdf(null);
  }, [isOpen, booking?.id]);

  // "Send on WhatsApp" on the order screen (normal orders) opens this modal with the flag set:
  // build the PDF in the background so the big "Step 2" button appears.
  useEffect(() => {
    if (!isOpen || !booking) return;
    const flag = (window as any).__spsAutoPrepareWhatsAppPdf;
    if (!flag) return;
    (window as any).__spsAutoPrepareWhatsAppPdf = false;
    const t = setTimeout(() => {
      handleDownloadPdfRef.current?.('share');
    }, 900);
    return () => clearTimeout(t);
  }, [isOpen, booking?.id]);

  if (!isOpen || !booking) return null;

  const handlePrint = () => {
    window.print();
  };

  // Egyptian numbers: 01xxxxxxxxx -> 201xxxxxxxxx (WhatsApp format, digits only)
  const whatsappNumber = (raw: string | undefined): string => {
    let d = (raw || '').replace(/\D/g, '');
    if (d.startsWith('00')) d = d.slice(2);
    if (d.length === 11 && d.startsWith('0')) return '20' + d.slice(1);
    if (d.length === 10 && d.startsWith('1')) return '20' + d;
    return d.length >= 8 ? d : '';
  };

  // Step 1: open the customer's chat with a greeting (must happen right on the tap), build the PDF meanwhile.
  const handleSendWhatsApp = () => {
    const num = whatsappNumber(booking.clientPhone);
    const name = (booking.clientName || '').trim();
    const greeting =
      booking.source === 'public_link'
        ? `Hello ${booking.clientName}, this is SPS Store. Your ${docType === 'quotation' ? 'invoice' : 'sheet'} ${booking.bookingNumber} (PDF) is coming in the next message.`
        : `Hello ${name} 👋

This is SPS Store. This number is your contact number for order ${booking.bookingNumber}.

We will send you your quotation here in a moment, and we will confirm the payment with you. Once it is confirmed, we will move forward together, step by step, until your order is delivered.

Please send us any details or questions right here. We are happy to help. 🌟

أهلاً ${name} 👋

معاك SPS Store. الرقم ده هو رقم التواصل الخاص بطلبك رقم ${booking.bookingNumber}.

هنبعتلك عرض السعر هنا حالاً، وهنأكد معاك الدفع. وأول ما يتأكد هنكمّل سوا خطوة بخطوة لحد ما الطلب يوصلك.

ابعتلنا هنا أي تفاصيل أو أسئلة، ويسعدنا نساعدك. 🌟`;
    if (num) window.open(`https://wa.me/${num}?text=${encodeURIComponent(greeting)}`, '_blank');
    else alert('This order has no valid phone number. The PDF will be prepared so you can pick the chat yourself.');
    handleDownloadPdf('share');
  };

  // Step 2: share the PDF file (share sheet), he picks the same chat and taps Send.
  const handleSharePendingPdf = async () => {
    if (!pendingPdf) return;
    const nav: any = navigator;
    if (nav.canShare && nav.canShare({ files: [pendingPdf.file] })) {
      try {
        await nav.share({ files: [pendingPdf.file], title: pendingPdf.filename });
        onWhatsAppSent?.(booking.id);
        setPendingPdf(null);
      } catch (e: any) {
        if (!(e && e.name === 'AbortError')) {
          pendingPdf.pdf.save(pendingPdf.filename);
          alert('Could not open the share sheet. The PDF was downloaded: attach it in WhatsApp with the paperclip.');
          onWhatsAppSent?.(booking.id);
        }
      }
    } else {
      pendingPdf.pdf.save(pendingPdf.filename);
      alert('This device cannot share the file directly. The PDF was downloaded: attach it in the same WhatsApp chat with the paperclip.');
      onWhatsAppSent?.(booking.id);
      setPendingPdf(null);
    }
  };

  const handleDownloadPdf = async (mode: 'save' | 'share' = 'save') => {
    const element = document.getElementById('printable-a4-area');
    if (!element) {
      window.print();
      return;
    }
    if (mode === 'share') setIsSharing(true);
    else setIsDownloading(true);

    // Create a pristine cloned copy without zoom or scale artifacts
    const clone = element.cloneNode(true) as HTMLElement;
    clone.style.zoom = '1';
    clone.style.transform = 'none';
    clone.style.width = '794px'; // Exactly standard A4 width at 96 DPI
    clone.style.maxWidth = '794px';
    clone.style.margin = '0 auto';
    clone.style.padding = '24px';
    clone.style.boxSizing = 'border-box';
    clone.style.backgroundColor = '#ffffff';

    const container = document.createElement('div');
    container.style.position = 'fixed';
    container.style.left = '-9999px';
    container.style.top = '0';
    container.style.width = '794px';
    container.style.zIndex = '-9999';
    container.style.backgroundColor = '#ffffff';
    container.appendChild(clone);
    document.body.appendChild(container);

    try {
      // html2canvas-pro understands modern CSS colors (oklch) that the old html2canvas crashed on.
      let libs: [typeof import('html2canvas-pro'), typeof import('jspdf')];
      try {
        libs = await Promise.all([import('html2canvas-pro'), import('jspdf')]);
      } catch (loadErr) {
        // The app was updated while this tab was open: the old file is gone. Reload to get the new one.
        console.warn('PDF library load failed (stale app version):', loadErr);
        alert('The app was just updated. It will refresh now, then please tap the button again.');
        window.location.reload();
        return;
      }
      const html2canvas = libs[0].default;
      const { jsPDF } = libs[1];
      // One broken or cross-site picture must never stop the whole PDF: load each picture
      // safely (as a local copy); if it cannot be loaded, leave that picture out.
      const imgs = Array.from(clone.querySelectorAll('img')) as HTMLImageElement[];
      await Promise.all(
        imgs.map(async (img) => {
          const src = img.getAttribute('src') || '';
          if (!src || src.startsWith('data:') || src.startsWith('blob:')) return;
          try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 8000);
            const res = await fetch(src, { mode: 'cors', signal: ctrl.signal });
            clearTimeout(timer);
            if (!res.ok) throw new Error('bad status');
            const blob = await res.blob();
            const dataUrl: string = await new Promise((resolve, reject) => {
              const fr = new FileReader();
              fr.onload = () => resolve(String(fr.result));
              fr.onerror = () => reject(fr.error);
              fr.readAsDataURL(blob);
            });
            img.removeAttribute('srcset');
            img.setAttribute('src', dataUrl);
          } catch {
            img.style.display = 'none';
          }
        })
      );
      // Make sure the local copies are decoded before drawing.
      await Promise.all(
        imgs
          .filter((i) => i.style.display !== 'none')
          .map((i) => (i.decode ? i.decode().catch(() => { i.style.display = 'none'; }) : Promise.resolve()))
      );
      const canvas = await html2canvas(clone, {
        scale: 2,
        useCORS: true,
        logging: false,
        scrollX: 0,
        scrollY: 0,
        backgroundColor: '#ffffff',
        imageTimeout: 8000,
      });
      const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const m = 6;
      const imgW = pageW - m * 2;
      const pxPerMm = canvas.width / imgW;
      const sliceHpx = Math.floor((pageH - m * 2) * pxPerMm);
      let y = 0;
      let first = true;
      while (y < canvas.height) {
        const h = Math.min(sliceHpx, canvas.height - y);
        const part = document.createElement('canvas');
        part.width = canvas.width;
        part.height = h;
        const ctx = part.getContext('2d')!;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, part.width, part.height);
        ctx.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
        if (!first) pdf.addPage();
        pdf.addImage(part.toDataURL('image/jpeg', 0.95), 'JPEG', m, m, imgW, h / pxPerMm);
        first = false;
        y += h;
      }
      const filename = `${docType === 'quotation' ? 'Quotation' : 'Workshop_Sheet'}_${booking.bookingNumber}.pdf`;
      if (mode === 'save') {
        pdf.save(filename);
      } else {
        // Step 2 is prepared in the background; the big green button appears after he sends the greeting.
        setPendingPdf({ file: new File([pdf.output('blob')], filename, { type: 'application/pdf' }), pdf, filename });
      }
    } catch (err) {
      console.warn('PDF export failed:', err);
      alert('Could not create the PDF file. Please try again, or use the Print button.' + (err && (err as any).message ? ' (' + String((err as any).message).slice(0, 120) + ')' : ''));
    } finally {
      if (document.body.contains(container)) {
        document.body.removeChild(container);
      }
      setIsDownloading(false);
      setIsSharing(false);
    }
  };

  handleDownloadPdfRef.current = handleDownloadPdf;

  const totalUnits = booking.items.reduce((acc, it) => acc + it.quantity, 0);
  const totalDeficit = booking.items.reduce((acc, it) => acc + it.deficitQuantity, 0);
  const totalRecommendedProduction = booking.items.reduce(
    (acc, it) => acc + (it.recommendedProduction || it.deficitQuantity),
    0
  );

  const depositPct = booking.depositPercentage ?? (booking.depositRate ? Math.round(booking.depositRate * 100) : 50);
  const remainingPct = Math.max(0, 100 - depositPct);
  const troopMeta = getScoutFare2Meta(booking.troopGroup);
  const routedTroopMeta = !troopMeta ? getScoutFare2Meta(booking.assignedFare2) : null;
  const activeFare2Meta = troopMeta || routedTroopMeta;

  return (
    <div
      id="print-modal-container"
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex flex-col sm:items-center sm:justify-center p-0 sm:p-4 overflow-hidden print:static print:inset-auto print:bg-white print:p-0 print:m-0 print:overflow-visible print:block"
    >
      {/* Modal Container: Fullscreen on mobile, rounded card on desktop */}
      <div className="w-full h-full sm:h-auto sm:max-h-[96vh] sm:max-w-4xl bg-slate-100 sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden print:bg-white print:max-h-none print:h-auto print:border-none print:shadow-none print:rounded-none print:overflow-visible print:w-full print:m-0">
        
        {/* Top Control Bar: Streamlined, Mobile-Optimized (Hidden strictly when printing) */}
        <div className="no-print print:hidden bg-slate-950 text-white p-3 sm:p-4 shrink-0 border-b border-slate-800 shadow-md">
          {/* Top Row: Title, Serial Badge & Close Button */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                <Printer className="w-4 h-4 text-amber-400" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs sm:text-sm font-black text-white truncate">Print Document</span>
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded-md bg-amber-400 text-slate-950 font-black shrink-0">
                    {booking.bookingNumber}
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/10 hover:bg-white/20 active:scale-90 text-white flex items-center justify-center transition-colors shrink-0"
              title="Close Preview"
            >
              <X className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>

          {/* Controls Row: Document Switcher, Notes & Print Action */}
          <div className="mt-2.5 pt-2.5 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
            {/* Segmented Document Switcher */}
            <div className="inline-flex p-1 bg-slate-900 rounded-xl border border-slate-800 flex-1 sm:flex-none">
              <button
                type="button"
                onClick={() => setDocType('quotation')}
                className={`flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  docType === 'quotation'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Quotation</span>
              </button>

              <button
                type="button"
                onClick={() => setDocType('production')}
                className={`flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  docType === 'production'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Factory className="w-3.5 h-3.5" />
                <span>Workshop Deficit</span>
              </button>
            </div>

            {/* Notes Toggle (Only for Client Quotation sheet, not Workshop Deficit) */}
            {docType === 'quotation' && booking.notes && (
              <button
                type="button"
                onClick={() => setIncludeNotes(!includeNotes)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors flex items-center gap-1.5 ${
                  includeNotes
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                    : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                }`}
                title="Toggle displaying notes in print/PDF"
              >
                <FileText className="w-3 h-3" />
                <span>{includeNotes ? '✓ Notes Included' : 'Notes Excluded'}</span>
              </button>
            )}

            {/* Download PDF Action */}
            <button
              type="button"
              disabled={isDownloading}
              onClick={() => handleDownloadPdf('save')}
              className="flex-1 sm:flex-none px-4 py-2 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white font-black text-xs sm:text-sm rounded-xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              title="Download PDF Document File"
            >
              {isDownloading ? (
                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <Download className="w-4 h-4 stroke-[2.5]" />
              )}
              <span>{isDownloading ? 'Downloading...' : 'Download PDF'}</span>
            </button>

            {/* Send on WhatsApp (two steps: greeting, then the PDF) for every order */}
            {docType === 'quotation' && (
            <button
              type="button"
              disabled={isSharing || isDownloading}
              onClick={handleSendWhatsApp}
              className="flex-1 sm:flex-none px-4 py-2 bg-green-600 hover:bg-green-700 active:scale-95 text-white font-black text-xs sm:text-sm rounded-xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              title="Share this invoice PDF on WhatsApp"
            >
              {isSharing ? (
                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <Send className="w-4 h-4 stroke-[2.5]" />
              )}
              <span>{isSharing ? 'Preparing...' : 'Send on WhatsApp'}</span>
            </button>
            )}

            {/* Step 2 of Send on WhatsApp */}
            {pendingPdf && (
              <button
                type="button"
                onClick={handleSharePendingPdf}
                className="w-full order-first px-4 py-3 bg-green-600 hover:bg-green-700 text-white font-black text-sm rounded-xl shadow-lg animate-pulse flex items-center justify-center gap-2 cursor-pointer"
              >
                <Send className="w-4 h-4 stroke-[2.5]" />
                <span>Step 2: Now send the PDF (pick the same chat)</span>
              </button>
            )}

            {/* Primary Print Action */}
            <button
              type="button"
              onClick={handlePrint}
              className="flex-1 sm:flex-none px-4 py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-black text-xs sm:text-sm rounded-xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <Printer className="w-4 h-4 stroke-[2.5]" />
              <span>Print</span>
            </button>
          </div>
        </div>

        {/* Preview Scrollable Viewport - Smooth Scrolling on Mobile */}
        <div className="flex-1 overflow-y-auto overflow-x-auto p-2 sm:p-6 bg-slate-100/90 print:bg-white print:p-0 print:overflow-visible flex flex-col items-center">
          {/* Embedded Print Stylesheet for Guaranteed Strict 1-Page A4 Output */}
          <style dangerouslySetInnerHTML={{
            __html: `
              @media print {
                @page {
                  size: A4 portrait;
                  margin: 7mm 8mm;
                }
                *, *::before, *::after {
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                }
                html, body {
                  background: #ffffff !important;
                  color: #0f172a !important;
                  margin: 0 !important;
                  padding: 0 !important;
                  width: 100% !important;
                  height: auto !important;
                  overflow: visible !important;
                  font-size: 13.5px !important;
                }
                .no-print,
                .print\\:hidden,
                button,
                nav,
                header,
                footer,
                aside,
                [role="navigation"] {
                  display: none !important;
                }
                #printable-a4-area {
                  zoom: 1 !important;
                  transform: none !important;
                  border: none !important;
                  box-shadow: none !important;
                  padding: 0 !important;
                  margin: 0 !important;
                  width: 100% !important;
                  max-width: 100% !important;
                  background: #ffffff !important;
                  font-size: 13.5px !important;
                  line-height: 1.5 !important;
                  page-break-after: avoid !important;
                  page-break-inside: avoid !important;
                  break-after: avoid !important;
                  break-inside: avoid !important;
                }
                #printable-a4-area table {
                  font-size: 13.5px !important;
                }
                #printable-a4-area th, #printable-a4-area td {
                  font-size: 13.5px !important;
                  padding-top: 6px !important;
                  padding-bottom: 6px !important;
                }
                .sheet-card {
                  page-break-inside: avoid !important;
                  break-inside: avoid !important;
                }
              }
            `
          }} />

          {/* A4 Sheet Simulation Canvas */}
          <div
            id="printable-a4-area"
            style={{
              zoom: previewScale === '0.75' ? 0.75 : 1.0,
            }}
            className="w-full max-w-[210mm] mx-auto bg-white border border-slate-200/90 shadow-xl rounded-xl sm:rounded-2xl p-3.5 sm:p-7 font-sans text-slate-900 print:border-none print:shadow-none print:rounded-none print:p-0 print:m-0 print:w-full print:max-w-none text-xs leading-relaxed transition-all"
          >
            {/* ============================================================== */}
            {/* DOCUMENT 1: OFFICIAL CLIENT QUOTATION (STRICT 1-PAGE A4)       */}
            {/* ============================================================== */}
            {docType === 'quotation' && (
              <div className="space-y-3.5 sm:space-y-4">
                {/* Header: Company Name, Phone, Email & Quotation Tag */}
                <div className="sheet-card flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b-2 border-slate-900 pb-3">
                  <div className="flex items-center gap-2.5 sm:gap-3">
                    <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-xl sm:rounded-2xl bg-white border border-slate-200/90 shadow-2xs p-1 flex items-center justify-center shrink-0 overflow-hidden">
                      <img
                        src="/sps-logo.png?v=4"
                        alt="Saint Paul Scouts"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div>
                      <h1 className="text-lg sm:text-2xl font-black tracking-tight text-slate-950 uppercase leading-tight">
                        SAINT PAUL SCOUTS WAREHOUSE
                      </h1>
                      <div className="text-[11px] sm:text-xs text-slate-600 flex flex-wrap items-center gap-2.5 sm:gap-4 mt-1 font-medium">
                        <span className="flex items-center gap-1.5 font-bold text-slate-800">
                          <Phone className="w-3.5 h-3.5 text-slate-500" />
                          <span>01215556301</span>
                        </span>
                        <span className="flex items-center gap-1.5 font-bold text-slate-800">
                          <Mail className="w-3.5 h-3.5 text-slate-500" />
                          <span>spsstore35@gmail.com</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="text-left sm:text-right flex sm:flex-col justify-between items-start sm:items-end">
                    <span className="inline-block px-3 py-1 rounded bg-blue-50 text-blue-900 border border-blue-200 font-mono font-black text-xs uppercase tracking-wider mb-1">
                      OFFICIAL QUOTATION
                    </span>
                    <div>
                      <div className="font-mono font-black text-sm sm:text-base text-slate-900">
                        {booking.bookingNumber}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Date:{' '}
                        <span className="font-bold text-slate-800">
                          {new Date(booking.createdAt).toLocaleDateString('en-US', {
                            year: 'numeric',
                            month: 'short',
                            day: 'numeric',
                          })}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Quotation Info: Client & Terms Card */}
                <div className="sheet-card grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50/80 border border-slate-200 rounded-xl sm:rounded-2xl p-3 sm:p-4">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider font-black text-slate-400 mb-1">
                      QUOTATION PREPARED FOR
                    </div>
                    <div className="text-base font-black text-slate-900 flex flex-wrap items-center gap-2">
                      <span>{booking.clientName}</span>
                      {troopMeta ? (
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-0.5 rounded-md border ${troopMeta.chipClass}`}
                        >
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: troopMeta.hex }}
                          />
                          <span>{troopMeta.label}</span>
                        </span>
                      ) : (
                        <>
                          {booking.troopGroup && (
                            <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 border border-slate-300">
                              {booking.troopGroup}
                            </span>
                          )}
                          {routedTroopMeta && (
                            <span
                              className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-0.5 rounded-md border ${routedTroopMeta.chipClass}`}
                            >
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: routedTroopMeta.hex }}
                              />
                              <span>→ {routedTroopMeta.label}</span>
                            </span>
                          )}
                        </>
                      )}
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5 font-medium">
                      Phone: <span className="font-semibold text-slate-800">{booking.clientPhone}</span>
                    </div>
                    {includeNotes && booking.notes && (
                      <div className="text-xs text-slate-700 mt-1.5 italic bg-white/90 p-2 rounded-lg border border-slate-200/80">
                        <strong className="text-slate-900 not-italic">Notes:</strong> {booking.notes}
                      </div>
                    )}
                  </div>

                </div>

                {/* Items Table: Mobile-Horizontal-Scrollable on screen, 100% full-width on print */}
                <div className="sheet-card border border-slate-200 rounded-xl sm:rounded-2xl overflow-x-auto print:overflow-visible">
                  <table className="w-full text-left border-collapse min-w-[560px] sm:min-w-full">
                    <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200 text-[11px]">
                      <tr>
                        <th className="py-2 px-3 text-center w-10">#</th>
                        <th className="py-2 px-3">Item Description</th>
                        <th className="py-2 px-3 text-left">Color</th>
                        <th className="py-2 px-3 text-center">Size</th>
                        <th className="py-2 px-3 text-center">Qty</th>
                        <th className="py-2 px-3 text-right">Unit Price (EGP)</th>
                        <th className="py-2 px-3 text-right">Line Total (EGP)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-xs bg-white">
                      {booking.items.map((it, idx) => (
                        <tr key={it.id}>
                          <td className="py-2 px-3 font-mono text-slate-400 font-bold text-center">{idx + 1}</td>
                          <td className="py-2 px-3 font-black text-slate-900">
                            <div className="flex items-center gap-3">
                              {it.productImage ? (
                                <img
                                  src={it.productImage}
                                  alt={it.productName}
                                  className="w-14 h-14 sm:w-16 sm:h-16 print:w-14 print:h-14 rounded-xl object-cover border border-slate-200 shadow-2xs shrink-0 bg-white"
                                />
                              ) : null}
                              <span>{it.productName}</span>
                            </div>
                          </td>
                          <td className="py-2 px-3 text-left">
                            <span className="inline-flex items-center gap-1.5 font-medium">
                              <span
                                className="w-3 h-3 rounded-full border border-slate-300 inline-block shrink-0 shadow-2xs"
                                style={{ backgroundColor: it.colorHex }}
                              />
                              <span className="text-slate-800 font-semibold">{it.colorName}</span>
                            </span>
                          </td>
                          <td className="py-2 px-3 text-center font-mono font-bold text-slate-800">
                            {!it.size || it.size === 'One Size' || it.size === 'Standard' ? 'Standard Size' : it.size}
                          </td>
                          <td className="py-2 px-3 text-center font-mono font-black text-slate-900">
                            {it.quantity}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-semibold text-slate-700">
                            {it.unitPrice.toFixed(2)} EGP
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-black text-slate-900">
                            {it.totalPrice.toFixed(2)} EGP
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Financial Summary Box (Aligned Right) */}
                <div className="sheet-card flex justify-end pt-0.5">
                  <div className="w-full sm:w-96 bg-slate-50/90 border border-slate-200 rounded-xl sm:rounded-2xl p-3.5 sm:p-4 space-y-1.5 shadow-2xs">
                    <div className="flex justify-between text-xs text-slate-600">
                      <span>Subtotal:</span>
                      <span className="font-mono font-bold text-slate-900">{booking.subtotal.toFixed(2)} EGP</span>
                    </div>

                    {booking.discount > 0 && (
                      <div className="flex justify-between text-xs text-rose-600 font-bold">
                        <span>Discount:</span>
                        <span className="font-mono">-{booking.discount.toFixed(2)} EGP</span>
                      </div>
                    )}

                    <div className="pt-1.5 border-t border-slate-200 flex justify-between text-sm sm:text-base font-black text-slate-900">
                      <span>Total Order Value:</span>
                      <span className="font-mono text-blue-900 text-sm sm:text-base font-black">{booking.total.toFixed(2)} EGP</span>
                    </div>

                    {/* Deposit Breakdown */}
                    {booking.status === 'done' ? (
                      <div className="pt-2 border-t border-dashed border-slate-300 space-y-1.5 text-xs">
                        <div className="flex justify-between font-bold text-emerald-900 text-xs">
                          <span>Total Amount Paid:</span>
                          <span className="font-mono text-emerald-950 font-black">{booking.total.toFixed(2)} EGP (100% Settled)</span>
                        </div>

                        <div className="flex justify-between text-xs text-slate-600">
                          <span>Payment Status:</span>
                          <span className="font-mono font-black text-emerald-700">
                            ✓ 100% FULLY PAID & SETTLED
                          </span>
                        </div>

                        <div className="flex justify-between font-bold text-slate-800 pt-1.5 border-t border-slate-200">
                          <span>Remaining Balance:</span>
                          <span className="font-mono font-black text-emerald-700">
                            0.00 EGP
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="pt-2 border-t border-dashed border-slate-300 space-y-1.5 text-xs">
                        <div className="flex justify-between font-bold text-amber-900 text-xs">
                          <span>{depositPct === 100 ? '100% Full Payment Required:' : `${depositPct}% Required Advance Deposit:`}</span>
                          <span className="font-mono text-amber-950 font-black">{booking.depositRequired.toFixed(2)} EGP</span>
                        </div>

                        <div className="flex justify-between text-xs text-slate-600">
                          <span>Deposit Payment Status:</span>
                          <span className={`font-mono font-black ${booking.depositPaid ? 'text-emerald-700' : 'text-amber-800'}`}>
                            {booking.depositPaid
                              ? 'RECEIVED & CONFIRMED'
                              : (depositPct === 100 ? 'PENDING FULL PAYMENT' : `PENDING ${depositPct}% PAYMENT`)}
                          </span>
                        </div>

                        <div className="flex justify-between font-bold text-slate-800 pt-1.5 border-t border-slate-200">
                          <span>{depositPct === 100 ? 'Remaining Balance:' : `${remainingPct}% Balance (Due on Handover):`}</span>
                          <span className="font-mono font-black">
                            {Math.max(0, booking.total - booking.depositRequired).toFixed(2)} EGP
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Terms Footer: Full width clean layout without signature block */}
                <div className="sheet-card pt-2.5 border-t border-slate-200 text-[11px] text-slate-600">
                  <div className="text-left w-full space-y-1">
                    {booking.status === 'done' ? (
                      <p className="font-semibold text-emerald-800">
                        • Order completed & delivered. Full payment of {booking.total.toFixed(2)} EGP received and settled in full.
                      </p>
                    ) : depositPct === 100 ? (
                      <p className="font-medium text-slate-600">
                        • Full 100% payment required to confirm booking and commence workshop production schedule.
                      </p>
                    ) : (
                      <>
                        <p className="font-medium text-slate-600">
                          • {depositPct}% advance deposit confirms booking and secures workshop manufacturing schedule.
                        </p>
                        <p className="font-medium text-slate-600">
                          • Remaining {remainingPct}% balance payable upon physical delivery & quality inspection.
                        </p>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* ============================================================== */}
            {/* DOCUMENT 2: WORKSHOP PRODUCTION & DEFICIT SHEET                */}
            {/* ============================================================== */}
            {docType === 'production' && (
              <div className="space-y-4 sm:space-y-5">
                {/* Header */}
                <div className="sheet-card flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b-2 border-slate-900 pb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-white border border-slate-200/90 shadow-2xs p-1 flex items-center justify-center shrink-0 overflow-hidden">
                      <img
                        src="/sps-logo.png?v=4"
                        alt="Saint Paul Scouts"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div>
                      <h1 className="text-lg sm:text-xl font-black tracking-tight text-slate-950 uppercase">
                        Workshop Production & Deficit Sheet
                      </h1>
                      <p className="text-xs font-semibold text-amber-800 mt-0.5">
                        Saint Paul Scouts Tailoring & Cutting Division
                      </p>
                      <div className="text-[10px] text-slate-500 mt-1 font-mono">
                        Target Order Reference: <span className="font-bold text-slate-900">{booking.bookingNumber}</span>
                      </div>
                    </div>
                  </div>

                  <div className="text-left sm:text-right">
                    <span className="inline-block px-3 py-1 rounded bg-amber-500 text-slate-950 font-black text-xs uppercase tracking-wider mb-1">
                      Workshop Production
                    </span>
                    <div className="text-[11px] text-slate-600 font-bold mt-0.5">
                      Date Issued: {new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                    </div>
                    <div className="text-[11px] text-slate-500 flex flex-wrap items-center sm:justify-end gap-1.5 mt-0.5">
                      <span>
                        Client: <span className="font-bold text-slate-800">{booking.clientName}</span>
                      </span>
                      {activeFare2Meta ? (
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md border ${activeFare2Meta.chipClass}`}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: activeFare2Meta.hex }}
                          />
                          <span>{activeFare2Meta.label}</span>
                        </span>
                      ) : booking.troopGroup ? (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                          {booking.troopGroup}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Deficit Notice Banner */}
                <div className="sheet-card bg-slate-950 text-white rounded-xl sm:rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">
                      Manufacturing Quota Summary
                    </div>
                    <div className="text-base sm:text-lg font-black mt-0.5">
                      {totalDeficit > 0 ? (
                        <span>Deficit Units to Manufacture: <span className="text-amber-400 font-mono">{totalDeficit}</span> units</span>
                      ) : (
                        <span className="text-emerald-400">All requested units currently available in warehouse stock</span>
                      )}
                    </div>
                    {canSeeStock && (<p className="text-[11px] text-slate-300 mt-0.5">
                      Recommended total production (covering deficit + buffer replenishments):{' '}
                      <strong className="text-white font-mono">{totalRecommendedProduction} units</strong>
                    </p>)}
                  </div>

                  <div className="sm:text-right font-mono text-xs border-t sm:border-t-0 border-slate-800 pt-2 sm:pt-0">
                    <div className="text-slate-400">Total Booking:</div>
                    <div className="text-base font-bold text-white">{totalUnits} units</div>
                  </div>
                </div>

                {/* Workshop Deficit Table */}
                <div className="sheet-card border border-slate-200 rounded-xl sm:rounded-2xl overflow-x-auto print:overflow-visible">
                  <table className="w-full text-left border-collapse min-w-[580px] sm:min-w-full">
                    <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200 text-[11px]">
                      <tr>
                        <th className="py-2 px-3">Item Description</th>
                        <th className="py-2 px-3 text-center">Color</th>
                        <th className="py-2 px-3 text-center">Size</th>
                        <th className="py-2 px-3 text-center">Client Ordered</th>
                        {canSeeStock && <th className="py-2 px-3 text-center">Warehouse Stock</th>}
                        <th className="py-2 px-3 text-center bg-amber-50 text-amber-950 font-black">
                          DEFICIT TO PRODUCE
                        </th>
                        {canSeeStock && <th className="py-2 px-3 text-center">Min Threshold</th>}
                        {canSeeStock && (<th className="py-2 px-3 text-center bg-blue-50 text-blue-950 font-bold">
                          Rec. Production
                        </th>)}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-xs bg-white">
                      {booking.items.map((it) => {
                        const hasDeficit = it.deficitQuantity > 0;
                        return (
                          <tr
                            key={it.id}
                            className={hasDeficit ? 'bg-amber-50/40 font-medium' : 'hover:bg-slate-50/50'}
                          >
                            <td className="py-2 px-3">
                              <div className="flex items-center gap-2.5">
                                {it.productImage ? (
                                  <img
                                    src={it.productImage}
                                    alt={it.productName}
                                    className="w-12 h-12 print:w-11 print:h-11 rounded-lg object-cover border border-slate-200 shrink-0 bg-white"
                                  />
                                ) : null}
                                <div className="font-bold text-slate-900">{it.productName}</div>
                              </div>
                            </td>
                            <td className="py-2 px-3 text-center">
                              <span className="inline-flex items-center gap-1">
                                <span
                                  className="w-2.5 h-2.5 rounded-full border border-slate-300"
                                  style={{ backgroundColor: it.colorHex }}
                                />
                                <span>{it.colorName}</span>
                              </span>
                            </td>
                            <td className="py-2 px-3 text-center font-mono font-bold">
                              {!it.size || it.size === 'One Size' || it.size === 'Standard' ? 'Standard Size' : it.size}
                            </td>
                            <td className="py-2 px-3 text-center font-mono font-bold text-slate-900">
                              {it.quantity}
                            </td>
                            {canSeeStock && (<td className="py-2 px-3 text-center font-mono text-slate-600">
                              {it.availableStock}
                            </td>)}
                            <td className="py-2 px-3 text-center font-mono font-black bg-amber-100/60 text-amber-950">
                              {hasDeficit ? (
                                <span className="inline-block px-2 py-0.5 rounded bg-rose-600 text-white font-bold">
                                  {it.deficitQuantity}
                                </span>
                              ) : (
                                <span className="text-slate-400 font-normal">0</span>
                              )}
                            </td>
                            {canSeeStock && (<td className="py-2 px-3 text-center font-mono text-slate-500">
                              {it.minThreshold || 5}
                            </td>)}
                            {canSeeStock && (<td className="py-2 px-3 text-center font-mono font-black text-blue-900 bg-blue-50/60">
                              {it.recommendedProduction || it.deficitQuantity}
                            </td>)}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Workshop Checklist */}
                <div className="sheet-card bg-slate-50 border border-slate-200 rounded-xl sm:rounded-2xl p-3.5 sm:p-4 space-y-2.5">
                  <div className="font-bold text-xs uppercase tracking-wider text-slate-700">
                    Workshop Production Quality & Milestone Sign-offs
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    <div className="p-2.5 bg-white border border-slate-200 rounded-lg">
                      <div className="font-bold text-slate-900 mb-0.5 flex items-center gap-1.5">
                        <input type="checkbox" className="w-3.5 h-3.5 rounded" />
                        <span>1. Fabric Cutting</span>
                      </div>
                      <div className="text-[10px] text-slate-500">Pattern cut for all deficit sizes</div>
                    </div>

                    <div className="p-2.5 bg-white border border-slate-200 rounded-lg">
                      <div className="font-bold text-slate-900 mb-0.5 flex items-center gap-1.5">
                        <input type="checkbox" className="w-3.5 h-3.5 rounded" />
                        <span>2. Assembly & Stitching</span>
                      </div>
                      <div className="text-[10px] text-slate-500">Sewing, overlocking & hems</div>
                    </div>

                    <div className="p-2.5 bg-white border border-slate-200 rounded-lg">
                      <div className="font-bold text-slate-900 mb-0.5 flex items-center gap-1.5">
                        <input type="checkbox" className="w-3.5 h-3.5 rounded" />
                        <span>3. Badges & Print</span>
                      </div>
                      <div className="text-[10px] text-slate-500">Scout badge embroidery applied</div>
                    </div>

                    <div className="p-2.5 bg-white border border-slate-200 rounded-lg">
                      <div className="font-bold text-slate-900 mb-0.5 flex items-center gap-1.5">
                        <input type="checkbox" className="w-3.5 h-3.5 rounded" />
                        <span>4. Ironing & Pack</span>
                      </div>
                      <div className="text-[10px] text-slate-500">Folded and labeled with SKU</div>
                    </div>
                  </div>
                </div>

                {/* Signatures */}
                <div className="sheet-card pt-4 border-t border-slate-200 grid grid-cols-2 gap-6 text-center text-[10px] text-slate-600">
                  <div>
                    <div className="h-10 border-b border-dashed border-slate-300 flex items-end justify-center pb-1">
                      <span className="font-semibold text-slate-700">Workshop Tailor Supervisor</span>
                    </div>
                    <div className="mt-1">Production Supervisor Verification</div>
                  </div>

                  <div>
                    <div className="h-10 border-b border-dashed border-slate-300 flex items-end justify-center pb-1">
                      <span className="font-semibold text-slate-700">Warehouse Receiving Officer</span>
                    </div>
                    <div className="mt-1">Finished Goods Warehouse Handover</div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
