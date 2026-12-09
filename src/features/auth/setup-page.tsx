import { Link } from "react-router-dom";
import { AlertTriangle, ArrowLeft, Database } from "lucide-react";
import { isSupabaseConfigured } from "../../lib/supabase";

export function SetupPage() {
  return (
    <main className="setup-page">
      <div className="setup-card">
        <div className="setup-icon"><Database size={24} /></div>
        <p className="eyebrow">KONFIGURASI AWAL</p>
        <h1>Hubungkan Presisi7 ke Supabase</h1>
        <p className="muted">Aplikasi belum menemukan konfigurasi Supabase yang valid.</p>
        <div className="setup-steps">
          <div><span>01</span><p>Buat project Supabase untuk environment development.</p></div>
          <div><span>02</span><p>Salin <code>.env.example</code> menjadi <code>.env.local</code>.</p></div>
          <div><span>03</span><p>Isi URL project dan anon/publishable key. Jangan masukkan service role key ke frontend.</p></div>
          <div><span>04</span><p>Jalankan migrasi database melalui Supabase CLI setelah konfigurasi lokal siap.</p></div>
        </div>
        {isSupabaseConfigured ? <div className="alert-success">Konfigurasi Supabase terdeteksi.</div> : <div className="alert-warning"><AlertTriangle size={17} /> Belum terhubung ke Supabase.</div>}
        <Link className="text-link" to="/login"><ArrowLeft size={16} /> Kembali ke halaman login</Link>
      </div>
    </main>
  );
}