import { useEffect, useRef, useState } from "react";
import { renderInlineText } from "../lib/inlineText";
import { api } from "../lib/api";

interface Achievement {
  id: string;
  name: string;
  node: string;
  description?: string;
  image?: string;
  imageAlt?: string;
}

const STORAGE_KEY = "lantern.achievements.v1";

function readUnlocked(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

async function makeAchievementImage(achievement: Achievement): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Image export is not available.");

  context.fillStyle = "#171b22";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = "#b88b4a";
  context.lineWidth = 12;
  context.strokeRect(34, 34, canvas.width - 68, canvas.height - 68);

  let textTop = 260;
  if (achievement.image) {
    const image = new Image();
    image.src = achievement.image;
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("The achievement image could not be loaded."));
    });
    const ratio = Math.max(940 / image.width, 560 / image.height);
    const width = image.width * ratio;
    const height = image.height * ratio;
    context.save();
    context.beginPath();
    context.rect(70, 80, 940, 560);
    context.clip();
    context.drawImage(image, 70 + (940 - width) / 2, 80 + (560 - height) / 2, width, height);
    context.restore();
    textTop = 730;
  }

  context.textAlign = "center";
  context.fillStyle = "#d8b779";
  context.font = "600 30px Arial, sans-serif";
  context.fillText("ACHIEVEMENT UNLOCKED", 540, textTop);
  context.fillStyle = "#f6f0e5";
  context.font = "700 58px Arial, sans-serif";
  const words = achievement.name.split(/\s+/);
  let line = "";
  let y = textTop + 105;
  for (const word of words) {
    const candidate = line ? line + " " + word : word;
    if (context.measureText(candidate).width > 880 && line) {
      context.fillText(line, 540, y);
      line = word;
      y += 76;
    } else line = candidate;
  }
  if (line) context.fillText(line, 540, y);

  const description = (achievement.description?.replace(/<\/?em>/g, "").trim()) || "A milestone in your journey through Lagos.";
  context.fillStyle = "#c8c5bd";
  context.font = "32px Arial, sans-serif";
  const descriptionWords = description.split(/\s+/);
  line = "";
  y += 100;
  for (const word of descriptionWords) {
    const candidate = line ? line + " " + word : word;
    if (context.measureText(candidate).width > 820 && line) {
      context.fillText(line, 540, y);
      line = word;
      y += 48;
    } else line = candidate;
  }
  if (line) context.fillText(line, 540, y);
  context.fillStyle = "#d8b779";
  context.font = "24px Arial, sans-serif";
  context.fillText("LAGOS · INTERACTIVE STORY", 540, 1250);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not create the achievement image.")), "image/png");
  });
}

export function AchievementPopup({ nodeId, enabled }: { nodeId: string; enabled: boolean }) {
  const [definitions, setDefinitions] = useState<Achievement[]>([]);
  const [queue, setQueue] = useState<Achievement[]>([]);
  const [message, setMessage] = useState("");
  const checkedNode = useRef<string | null>(null);
  const current = queue[0];

  useEffect(() => {
    let active = true;
    fetch("/story/achievements.json")
      .then((response) => {
        if (!response.ok) throw new Error("Achievements could not be loaded.");
        return response.json() as Promise<Achievement[]>;
      })
      .then((items) => active && setDefinitions(items))
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!enabled || !definitions.length || checkedNode.current === nodeId) return;
    checkedNode.current = nodeId;
    const newlyUnlocked = definitions.filter((item) => item.node === nodeId && !readUnlocked().includes(item.id));
    if (!newlyUnlocked.length) return;
    const unlocked = new Set(readUnlocked());
    newlyUnlocked.forEach((item) => unlocked.add(item.id));
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify([...unlocked])); } catch { /* storage may be unavailable */ }
    for (const item of newlyUnlocked) void api.unlockAchievement(item.id, nodeId).catch(() => undefined);
    setQueue((existing) => [...existing, ...newlyUnlocked]);
  }, [definitions, enabled, nodeId]);

  const dismiss = () => {
    setMessage("");
    setQueue((items) => items.slice(1));
  };

  const save = async () => {
    if (!current) return;
    try {
      const blob = await makeAchievementImage(current);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `achievement-${current.id}.png`;
      link.click();
      URL.revokeObjectURL(url);
      setMessage("Achievement image saved.");
    } catch {
      setMessage("Could not save the image. Check the image path and try again.");
    }
  };

  const share = async () => {
    if (!current) return;
    const description = current.description?.replace(/<\/?em>/g, "") ?? "";
    const text = `I unlocked "${current.name}" in Lagos! ${description}`.trim();
    try {
      const blob = await makeAchievementImage(current);
      const file = new File([blob], `achievement-${current.id}.png`, { type: "image/png" });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: current.name, text, files: [file] });
      } else if (navigator.share) {
        await navigator.share({ title: current.name, text, url: window.location.href });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text + " " + window.location.href);
        setMessage("Achievement text copied. You can paste it into your social post.");
      } else {
        setMessage("Sharing is not supported in this browser. Save the image instead.");
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      setMessage("Sharing was unavailable. You can still save the achievement image.");
    }
  };

  if (!current) return null;
  return (
    <div className="achievement-scrim" role="presentation">
      <section className="achievement-card" role="dialog" aria-modal="true" aria-labelledby="achievement-title">
        <button type="button" className="achievement-close" onClick={dismiss} aria-label="Close achievement">×</button>
        <p className="achievement-kicker">Achievement unlocked</p>
        {current.image ? (
          <img className="achievement-art" src={current.image} alt={current.imageAlt ?? ""} />
        ) : (
          <div className="achievement-emblem" aria-hidden="true">✦</div>
        )}
        <h2 id="achievement-title">{current.name}</h2>
        <p className="achievement-description">
          {current.description?.trim() ? renderInlineText(current.description) : "You have unlocked a new achievement in Lagos."}
        </p>
        {message && <p className="achievement-message" role="status">{message}</p>}
        <div className="achievement-actions">
          <button type="button" className="btn btn--primary" onClick={share}>Share</button>
          <button type="button" className="btn" onClick={save}>Save</button>
        </div>
      </section>
    </div>
  );
}
