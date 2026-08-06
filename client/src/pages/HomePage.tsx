import { FormEvent, useState } from "react";
import { ArrowRight, LockKeyhole, Plus, Radio, ShieldCheck, Users } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import { Brand } from "../components/Brand";

function extractInviteCode(value: string): string {
  const trimmed = value.trim();
  const match = trimmed.match(/\/join\/([A-Za-z0-9]{8,32})(?:[/?#]|$)/);
  return match?.[1] ?? trimmed;
}

export function HomePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const notice = searchParams.get("notice");

  const createRoom = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await api.createRoom();
      navigate(`/room/${result.room.inviteCode}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось создать комнату");
      setBusy(false);
    }
  };

  const joinRoom = (event: FormEvent) => {
    event.preventDefault();
    const inviteCode = extractInviteCode(code);
    if (!/^[A-Za-z0-9]{8,32}$/.test(inviteCode)) {
      setError("Вставьте корректный код или ссылку-приглашение");
      return;
    }
    navigate(`/join/${inviteCode}`);
  };

  return (
    <main className="landing-page">
      <nav className="landing-nav"><Brand /><span className="landing-nav__badge"><span /> Бета · до 6 участников</span></nav>
      <div className="landing-grid">
        <section className="hero-copy">
          <div className="eyebrow"><Radio size={15} /> Комната открывается за секунды</div>
          <h1>Ближе к голосу.<br /><em>Без лишнего.</em></h1>
          <p>Приватные голосовые комнаты без регистрации. Создайте ссылку, позовите своих и говорите — прямо в браузере.</p>
          <div className="hero-actions">
            <button type="button" className="button button--primary button--hero" onClick={() => void createRoom()} disabled={busy}>
              <Plus size={19} /> {busy ? "Создаём…" : "Создать комнату"}
            </button>
            <span className="hero-hint"><ShieldCheck size={16} /> Никаких аккаунтов и паролей</span>
          </div>
          {(error || notice) && <div className={error ? "inline-error" : "inline-notice"}>{error || (notice === "closed" ? "Комната закрыта" : notice === "kicked" ? "Вы были удалены из комнаты" : "Вы вышли из комнаты")}</div>}
        </section>

        <section className="join-card">
          <div className="join-card__visual">
            <div className="signal-orbit signal-orbit--one" />
            <div className="signal-orbit signal-orbit--two" />
            <div className="join-card__mark"><Radio size={31} /></div>
            <div className="floating-avatar floating-avatar--one">АК</div>
            <div className="floating-avatar floating-avatar--two">М</div>
            <div className="floating-avatar floating-avatar--three">ДС</div>
          </div>
          <div className="join-card__content">
            <span className="join-card__label">Уже есть приглашение?</span>
            <h2>Присоединиться</h2>
            <form onSubmit={joinRoom}>
              <label htmlFor="invite-code">Код или ссылка комнаты</label>
              <div className="code-input">
                <LockKeyhole size={17} />
                <input id="invite-code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="Например, 7KmP4xQ9Ab" autoComplete="off" />
                <button type="submit" aria-label="Присоединиться"><ArrowRight size={18} /></button>
              </div>
            </form>
            <div className="join-card__meta"><Users size={15} /><span>Поддерживаются Chrome и Edge</span></div>
          </div>
        </section>
      </div>
      <footer className="landing-footer"><span>© 2026 Поток</span><span>WebRTC · Прямое соединение</span></footer>
    </main>
  );
}
