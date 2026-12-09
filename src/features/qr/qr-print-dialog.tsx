import { useEffect, useState } from "react";
import { Download, Printer } from "lucide-react";
import { Modal } from "../../components/ui/modal";

export type QrCard = {
  student_name: string;
  nis: string;
  class_name: string;
  raw_token: string;
};

type Props = {
  open: boolean;
  onClose: () => void;
  cards: QrCard[];
  schoolName: string;
};

const LOGO_URL = "/logo-presisi7.png";
const SMK_LOGO_URL = "/logo-smk7.png";
const CARD_WIDTH = 85.6;
const CARD_HEIGHT = 53.98;

async function loadImageDataUrl(url: string): Promise<string | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Logo gagal dibaca."));
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export function QrPrintDialog({ open, onClose, cards, schoolName }: Props) {
  const [images, setImages] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isBuilding, setIsBuilding] = useState(false);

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
          next[card.raw_token] = await QRCode.toDataURL(card.raw_token, {
            errorCorrectionLevel: "M",
            margin: 1,
            width: 480,
            color: { dark: "#1E2A78", light: "#FFFFFF" },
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
  }, [open, cards]);

  const downloadPdf = async () => {
    if (cards.length === 0 || Object.keys(images).length === 0) return;
    setIsBuilding(true);
    setError(null);
    try {
      const { jsPDF } = await import("jspdf");
      const [logo, smkLogo] = await Promise.all([
        loadImageDataUrl(LOGO_URL),
        loadImageDataUrl(SMK_LOGO_URL),
      ]);
      const doc = new jsPDF({ unit: "mm", format: "a4" });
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

      const drawCard = (card: QrCard, x: number, y: number) => {
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(203, 213, 225);
        doc.roundedRect(x, y, CARD_WIDTH, CARD_HEIGHT, 3, 3, "FD");

        doc.setFillColor(30, 42, 120);
        doc.rect(x, y + CARD_HEIGHT - 1.1, CARD_WIDTH, 1.1, "F");
        doc.setFillColor(22, 163, 74);
        doc.rect(x, y + CARD_HEIGHT - 1.1, CARD_WIDTH * 0.36, 1.1, "F");
        doc.setFillColor(14, 165, 233);
        doc.rect(x + CARD_WIDTH * 0.36, y + CARD_HEIGHT - 1.1, CARD_WIDTH * 0.18, 1.1, "F");

        if (logo) {
          doc.addImage(logo, "PNG", x + 4, y + 3, 12, 12.2);
        } else {
          doc.setFont("helvetica", "bold");
          doc.setFontSize(14);
          doc.setTextColor(30, 42, 120);
          doc.text("P7", x + 4, y + 14);
        }

        if (smkLogo) {
          doc.addImage(smkLogo, "PNG", x + CARD_WIDTH - 16, y + 3, 12, 12);
        }

        doc.setFont("helvetica", "bold");
        doc.setFontSize(5.6);
        doc.setTextColor(100, 116, 139);
        doc.text("KARTU PRESENSI SISWA", x + 18.5, y + 8.4);

        doc.setFont("helvetica", "bold");
        doc.setFontSize(10.5);
        doc.setTextColor(15, 23, 42);
        const nameLines = doc.splitTextToSize(card.student_name, 50);
        doc.text(nameLines.slice(0, 2), x + 4, y + 26.5);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.2);
        doc.setTextColor(71, 85, 105);
        doc.text(`NIS ${card.nis}`, x + 4, y + 35.5);
        doc.text(card.class_name || "Tanpa kelas", x + 4, y + 40.8);

        const qrImage = images[card.raw_token];
        if (qrImage) {
          doc.addImage(qrImage, "PNG", x + 57, y + 16.5, 24, 24);
        }
        doc.setFontSize(4.4);
        doc.setTextColor(100, 116, 139);
        doc.text("PINDAI UNTUK PRESENSI", x + 57, y + 42.2);

        doc.setDrawColor(226, 232, 240);
        doc.line(x + 4, y + 45.5, x + CARD_WIDTH - 4, y + 45.5);
        doc.setFontSize(5.4);
        doc.setTextColor(100, 116, 139);
        const school = doc.splitTextToSize(schoolName, 42);
        doc.text(school.slice(0, 1), x + 4, y + 49.2);
        doc.setTextColor(30, 42, 120);
        doc.setFont("helvetica", "bold");
        doc.text("PRESISI7", x + CARD_WIDTH - 4, y + 49.2, { align: "right" });
      };

      cards.forEach((card, index) => {
        const slot = index % perPage;
        if (slot === 0 && index > 0) doc.addPage();
        const column = slot % columns;
        const row = Math.floor(slot / columns);
        const x = marginX + column * (CARD_WIDTH + gap);
        const y = marginY + row * (CARD_HEIGHT + gap);
        drawCard(card, x, y);
      });

      doc.save(cards.length === 1 ? "kartu-qr-siswa.pdf" : "kartu-qr-siswa-batch.pdf");
    } catch {
      setError("PDF gagal dibuat.");
    } finally {
      setIsBuilding(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Kartu QR siswa"
      description="Ukuran kartu 85,6 × 53,98 mm. Token mentah hanya tersedia pada tampilan ini."
    >
      <div className="qr-print-body">
        {cards.length === 0 ? (
          <p className="alert-warning" role="alert">Tidak ada token baru untuk dicetak.</p>
        ) : (
          <div className={cards.length === 1 ? "id-card-grid single" : "id-card-grid"}>
            {cards.map((card) => (
              <article key={card.raw_token} className="id-card">
                <div className="id-card-corner" aria-hidden="true" />
                <header className="id-card-head">
                  <img src={LOGO_URL} alt="Presisi7" width={44} height={45} />
                  <span>KARTU PRESENSI SISWA</span>
                  <img
                    src={SMK_LOGO_URL}
                    alt="SMK Negeri 7 Pandeglang"
                    className="id-card-smk"
                    width={38}
                    height={38}
                  />
                </header>
                <div className="id-card-body">
                  <div className="id-card-info">
                    <strong>{card.student_name}</strong>
                    <span>NIS {card.nis}</span>
                    <span>{card.class_name || "Tanpa kelas"}</span>
                  </div>
                  <div className="id-card-qr">
                    {images[card.raw_token] ? (
                      <img
                        src={images[card.raw_token]}
                        alt={`Kode QR ${card.student_name}`}
                        width={120}
                        height={120}
                      />
                    ) : (
                      <div className="qr-placeholder" aria-hidden="true" />
                    )}
                    <small>Pindai untuk presensi</small>
                  </div>
                </div>
                <footer className="id-card-foot">
                  <span>{schoolName}</span>
                  <strong>PRESISI7</strong>
                </footer>
                <span className="id-card-bar" aria-hidden="true"><i /><i /><i /></span>
              </article>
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
            <Download size={15} aria-hidden="true" /> {isBuilding ? "Membuat PDF..." : "Unduh PDF"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
