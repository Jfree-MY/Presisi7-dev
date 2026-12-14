import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, Printer } from "lucide-react";
import { Modal } from "../../components/ui/modal";
import { SchoolLogo } from "../../components/branding/school-logo";
import { useSchoolBranding } from "../../app/branding-provider";
import { ensureContrast, mixHex, normalizeHex, type SchoolBranding } from "../../lib/branding";

export type QrCard = {
  student_name: string;
  nis: string;
  class_name: string;
  qr_value: string;
};

type Props = {
  open: boolean;
  onClose: () => void;
  cards: QrCard[];
};

const APP_LOGO_URL = "/logo-presisi7.png";
const CARD_WIDTH = 85.6;
const CARD_HEIGHT = 53.98;

async function waitForImages(root: HTMLElement) {
  const images = Array.from(root.querySelectorAll("img"));
  await Promise.all(
    images.map(
      (image) =>
        new Promise<void>((resolve) => {
          if (image.complete) {
            resolve();
            return;
          }
          image.addEventListener("load", () => resolve(), { once: true });
          image.addEventListener("error", () => resolve(), { once: true });
        }),
    ),
  );
}

type CardTheme = { primary: string; barMid: string; barLight: string };

function QrCardView({
  card,
  image,
  branding,
  theme,
  innerRef,
}: {
  card: QrCard;
  image: string | undefined;
  branding: SchoolBranding;
  theme: CardTheme;
  innerRef?: (element: HTMLElement | null) => void;
}) {
  return (
    <article className="id-card" ref={innerRef}>
      <div className="id-card-corner" aria-hidden="true" />
      <header className="id-card-head">
        <img src={APP_LOGO_URL} alt="Presisi7" width={44} height={45} />
        <span>KARTU PRESENSI SISWA</span>
        <SchoolLogo branding={branding} size="sm" className="id-card-school-logo" />
      </header>
      <div className="id-card-body">
        <div className="id-card-info">
          <strong>{card.student_name}</strong>
          <span>NIS {card.nis}</span>
          <span>{card.class_name || "Tanpa kelas"}</span>
        </div>
        <div className="id-card-qr">
          {image ? (
            <img src={image} alt={`Kode QR ${card.student_name}`} width={120} height={120} />
          ) : (
            <div className="qr-placeholder" aria-hidden="true" />
          )}
          <small>Pindai untuk presensi</small>
        </div>
      </div>
      <footer className="id-card-foot">
        <span>{branding.school_name}</span>
        <strong>PRESISI7</strong>
      </footer>
      <span className="id-card-bar" aria-hidden="true">
        <i style={{ background: theme.primary }} />
        <i style={{ background: theme.barMid }} />
        <i style={{ background: theme.barLight }} />
      </span>
    </article>
  );
}

export function QrPrintDialog({ open, onClose, cards }: Props) {
  const { branding } = useSchoolBranding();
  const [images, setImages] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isBuilding, setIsBuilding] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const cardRefs = useRef(new Map<string, HTMLElement>());
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const captureCache = useRef(new Map<string, string>());

  const theme = useMemo(() => {
    const primary = normalizeHex(branding.theme_color) ?? "#0F766E";
    return {
      primary,
      ink: ensureContrast(primary, "#FFFFFF", 4.5),
      qrDark: ensureContrast(primary, "#FFFFFF", 7),
      barMid: mixHex(primary, "#FFFFFF", 0.34),
      barLight: mixHex(primary, "#FFFFFF", 0.62),
    };
  }, [branding.theme_color]);

  useEffect(() => {
    if (!open || cards.length === 0) return;
    let cancelled = false;
    setError(null);
    setImages({});

    void (async () => {
      try {
        const QRCode = (await import("qrcode")).default;
        const next: Record<string, string> = {};
        for (const card of cards) {
          next[card.qr_value] = await QRCode.toDataURL(card.qr_value, {
            errorCorrectionLevel: "M",
            margin: 1,
            width: 480,
            color: { dark: theme.qrDark, light: "#FFFFFF" },
          });
        }
        if (!cancelled) setImages(next);
      } catch {
        if (!cancelled) setError("Gambar QR gagal dibuat.");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, cards, theme.qrDark]);

  const downloadPdf = async () => {
    if (cards.length === 0 || Object.keys(images).length === 0) return;
    setIsBuilding(true);
    setError(null);
    setProgress({ done: 0, total: cards.length });
    try {
      const [{ jsPDF }, { default: html2canvas }] = await Promise.all([
        import("jspdf"),
        import("html2canvas"),
      ]);
      const relaxTextClips = (document: Document) => {
        document.querySelectorAll<HTMLElement>(".id-card-info strong").forEach((node) => {
          node.style.display = "block";
          node.style.webkitLineClamp = "unset";
          node.style.overflow = "visible";
        });
        document.querySelectorAll<HTMLElement>(".id-card-foot span").forEach((node) => {
          node.style.overflow = "visible";
          node.style.textOverflow = "clip";
        });
      };
      const captureOptions = {
        scale: 2,
        backgroundColor: "#FFFFFF",
        useCORS: true,
        logging: false,
        onclone: relaxTextClips,
      };
      const shots: string[] = [];
      let done = 0;

      const cacheShot = (canvas: HTMLCanvasElement, key: string) => {
        const shot = canvas.toDataURL("image/jpeg", 0.92);
        captureCache.current.set(key, shot);
        return shot;
      };

      const captureOne = async (element: HTMLElement, key: string) => {
        await waitForImages(element);
        const canvas = await html2canvas(element, captureOptions);
        return cacheShot(canvas, key);
      };

      if (cards.length <= 120) {
        // Capture the whole sheet once, then slice each card. This is much
        // faster than running html2canvas once per card.
        const sheet = sheetRef.current;
        if (!sheet) throw new Error("Lembar kartu tidak ditemukan.");
        await waitForImages(sheet);
        const sheetCanvas = await html2canvas(sheet, captureOptions);
        const sheetRect = sheet.getBoundingClientRect();
        const elements = Array.from(sheet.querySelectorAll<HTMLElement>(".id-card"));
        for (const [index, card] of cards.entries()) {
          let shot = captureCache.current.get(card.qr_value);
          if (!shot) {
            const element = elements[index];
            if (!element) throw new Error("Kartu tidak ditemukan.");
            const rect = element.getBoundingClientRect();
            const width = Math.max(1, Math.round(rect.width * 2));
            const height = Math.max(1, Math.round(rect.height * 2));
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const context = canvas.getContext("2d");
            if (!context) throw new Error("Kanvas PDF tidak tersedia.");
            context.fillStyle = "#FFFFFF";
            context.fillRect(0, 0, width, height);
            context.drawImage(
              sheetCanvas,
              Math.round((rect.left - sheetRect.left) * 2),
              Math.round((rect.top - sheetRect.top) * 2),
              width,
              height,
              0,
              0,
              width,
              height,
            );
            shot = cacheShot(canvas, card.qr_value);
          }
          shots.push(shot);
          done += 1;
          setProgress({ done, total: cards.length });
        }
      } else {
        for (const card of cards) {
          const shot =
            captureCache.current.get(card.qr_value) ??
            (await captureOne(cardRefs.current.get(card.qr_value) as HTMLElement, card.qr_value));
          shots.push(shot);
          done += 1;
          setProgress({ done, total: cards.length });
        }
      }

      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageWidth = 210;
      const pageHeight = 297;
      const gap = 4;
      const single = cards.length === 1;
      const columns = single ? 1 : 2;
      const rowsPerPage = single ? 1 : 5;
      const perPage = columns * rowsPerPage;
      const marginX = single
        ? (pageWidth - CARD_WIDTH) / 2
        : (pageWidth - (CARD_WIDTH * 2 + gap)) / 2;
      const marginY = single
        ? (pageHeight - CARD_HEIGHT) / 2
        : (pageHeight - (CARD_HEIGHT * 5 + gap * 4)) / 2;

      shots.forEach((shot, index) => {
        const slot = index % perPage;
        if (slot === 0 && index > 0) doc.addPage();
        const column = slot % columns;
        const row = Math.floor(slot / columns);
        const lastOdd = !single && index === shots.length - 1 && shots.length % 2 === 1;
        const x = lastOdd
          ? (pageWidth - CARD_WIDTH) / 2
          : marginX + column * (CARD_WIDTH + gap);
        const y = marginY + row * (CARD_HEIGHT + gap);
        doc.addImage(shot, "JPEG", x, y, CARD_WIDTH, CARD_HEIGHT);
      });

      doc.save(cards.length === 1 ? "kartu-qr-siswa.pdf" : "kartu-qr-siswa-batch.pdf");
    } catch {
      setError("PDF gagal dibuat.");
    } finally {
      setIsBuilding(false);
      setProgress(null);
    }
  };

  return (
    <>
      <Modal
      open={open}
      onClose={onClose}
      title="Kartu QR siswa"
      description="Ukuran kartu 85,6 x 53,98 mm. Kartu yang sudah terbit dapat dicetak ulang tanpa membuat token baru."
    >
      <div className="qr-print-body">
        {cards.length === 0 ? (
          <p className="alert-warning" role="alert">Tidak ada kartu untuk dicetak.</p>
        ) : (
          <div className={cards.length === 1 ? "id-card-grid single" : "id-card-grid"}>
            {cards.map((card) => (
              <QrCardView
                key={card.qr_value}
                card={card}
                image={images[card.qr_value]}
                branding={branding}
                theme={theme}
                innerRef={(element) => {
                  if (element) cardRefs.current.set(card.qr_value, element);
                  else cardRefs.current.delete(card.qr_value);
                }}
              />
            ))}
          </div>
        )}

        {error ? <p className="alert-error" role="alert">{error}</p> : null}

        <div className="modal-actions">
          <button type="button" className="button-quiet" onClick={onClose}>Tutup</button>
          <button
            type="button"
            className="button-outline"
            onClick={() => window.print()}
            disabled={cards.length === 0}
          >
            <Printer size={15} aria-hidden="true" /> Cetak
          </button>
          <button
            type="button"
            className="button-primary"
            onClick={() => void downloadPdf()}
            disabled={cards.length === 0 || Object.keys(images).length === 0 || isBuilding}
          >
            <Download size={15} aria-hidden="true" /> {isBuilding
              ? `PDF ${progress?.done ?? 0}/${progress?.total ?? cards.length}...`
              : "Unduh PDF"}
          </button>
        </div>
      </div>
      </Modal>
      {open
        ? createPortal(
            <div ref={sheetRef} className={`qr-print-sheet${cards.length === 1 ? " single" : ""}`} aria-hidden="true">
              {cards.map((card) => (
                <QrCardView
                  key={card.qr_value}
                  card={card}
                  image={images[card.qr_value]}
                  branding={branding}
                  theme={theme}
                />
              ))}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
