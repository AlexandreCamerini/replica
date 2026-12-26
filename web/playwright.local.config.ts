// Só para esta máquina (não versionar): roda a bateria com o Chrome do sistema, porque os navegadores do Playwright não estão instalados.
import base from "./playwright.config";

export default {
  ...base,
  reporter: [["list"]],
  projects: (base.projects ?? []).map((p) => ({ ...p, use: { ...p.use, channel: "chrome" } })),
};
