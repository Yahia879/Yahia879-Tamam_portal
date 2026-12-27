type Message = { sessionId: string; messageId: string };

async function readableResponse(response: Response) {
  if (response.ok) return response;
  const data = await response.json().catch(() => ({}));
  throw new Error(typeof data.error === "string" ? data.error : "تعذّر الاتصال بخدمة صوت سِراج.");
}

export async function readBufferedRexSpeech(message: Message, signal: AbortSignal) {
  const response = await readableResponse(await fetch("/api/rex/speech", {
    method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...message, playback: "buffered" }),
  }));
  if (!response.body || !response.headers.get("content-type")?.includes("application/x-ndjson")) {
    throw new Error("تعذّر بدء تشغيل الرد الصوتي.");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let audio: string | undefined;
  try {
    for (;;) {
      const packet = await reader.read();
      if (packet.done) throw new Error("انقطع الرد الصوتي. حاول تشغيله مجددًا.");
      buffer += decoder.decode(packet.value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      if (buffer.length > 8_100_000) throw new Error("تعذّر قراءة الرد الصوتي.");
      for (const line of lines) {
        if (!line.trim()) continue;
        const item = JSON.parse(line);
        if (typeof item.error === "string") throw new Error(item.error);
        if (item.done === true && audio) return audio;
        if (typeof item.audio === "string") audio = item.audio;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function readRexTranscript(blob: Blob, signal: AbortSignal) {
  const response = await readableResponse(await fetch("/api/rex/transcription", {
    method: "POST", signal, headers: { "Content-Type": blob.type }, body: blob,
  }));
  const result = await response.json();
  if (typeof result.text !== "string") throw new Error("تعذّر قراءة نتيجة تفريغ التسجيل.");
  return result.text;
}
