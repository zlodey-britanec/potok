import { FormEvent, useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, LockKeyhole, Radio, RefreshCw, Users } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api/client";
import type { RoomInfo } from "../types";
import { Brand } from "../components/Brand";

export function JoinPage() {
  const { inviteCode = "" } = useParams();
  const navigate = useNavigate();
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setRoom(null);
    void api.getRoom(inviteCode)
      .then((result) => {
        if (!active) return;
        if (result.session) {
          navigate(`/room/${inviteCode}`, { replace: true });
          return;
        }
        setRoom(result.room);
      })
      .catch((caught: unknown) => {
        if (active) setError(caught instanceof Error ? caught.message : "Ссылка недействительна");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [inviteCode, loadAttempt, navigate]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim().replace(/\s+/g, " ");
    if (trimmed.length < 2 || trimmed.length > 24 || /[<>]/.test(trimmed)) {
      setError("Введите имя от 2 до 24 символов без HTML-разметки");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.joinRoom(inviteCode, trimmed);
      navigate(`/room/${inviteCode}`, { replace: true });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось войти в комнату");
      setBusy(false);
    }
  };

  return (
    <main className="join-page">
      <div className="join-page__nav"><Brand /><Link to="/"><ArrowLeft size={16} /> На главную</Link></div>
      <section className="guest-card">
        {loading ? (
          <div className="page-loader"><span className="spinner" /><p>Проверяем приглашение…</p></div>
        ) : room ? (
          <>
            <div className="guest-card__icon"><Radio size={24} /></div>
            <span className="eyebrow">Вас пригласили</span>
            <h1>{room.name}</h1>
            <div className="guest-card__status">
              <span><span className="live-dot" /> Комната активна</span>
              <span><Users size={14} /> {room.activeParticipants ?? 0}/{room.maxParticipants}</span>
              {room.isLocked && <span><LockKeyhole size={14} /> Вход закрыт</span>}
            </div>
            <form onSubmit={submit}>
              <label className="field-label" htmlFor="display-name">Ваше имя</label>
              <input
                id="display-name"
                className="text-input"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Как к вам обращаться?"
                minLength={2}
                maxLength={24}
                autoFocus
                autoComplete="name"
              />
              {error && <div className="inline-error" role="alert">{error}</div>}
              <button type="submit" className="button button--primary button--wide" disabled={busy || room.isLocked}>
                {busy ? "Подключаем…" : "Войти в комнату"} <ArrowRight size={18} />
              </button>
            </form>
            <p className="guest-card__privacy">Без регистрации. Имя видно только участникам этой комнаты.</p>
          </>
        ) : (
          <div className="error-state">
            <LockKeyhole size={30} />
            <h1>Не удалось открыть комнату</h1>
            <p>{error || "Ссылка недействительна"}</p>
            <button type="button" className="button button--primary" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>
              <RefreshCw size={16} /> Повторить
            </button>
            <Link to="/" className="button button--secondary">На главную</Link>
          </div>
        )}
      </section>
    </main>
  );
}
