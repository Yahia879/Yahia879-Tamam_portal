export function readRegistrationProof(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const fail = () => reject(new Error("تعذر قراءة مرفق إثبات الصفة"));
    reader.onerror = fail;
    reader.onabort = fail;
    reader.onload = () => {
      const base64 =
        typeof reader.result === "string" ? reader.result.split(",", 2)[1] : "";
      if (base64) resolve(base64);
      else fail();
    };
    reader.readAsDataURL(file);
  });
}
