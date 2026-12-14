// SPDX-License-Identifier: LGPL-3.0-only
// Reproduz lógica do YARG/YARG.Core (LGPL-3.0). Veja THIRD-PARTY-NOTICES.md.
/**
 * Nome do arquivo de uma carreira instalada em `<dados>/custom/careers/`.
 *
 * Contrato (Assets/Script/Settings/Customization/CustomContent.cs @ 6eeb988a, GetFileNameForPreset):
 *   if (fileName.Length > 20) fileName = fileName[..20];
 *   fileName = PathHelper.SanitizeFileName(fileName);   // Regex "([^a-zA-Z0-9])" -> "_"
 *   fileName += $".{preset.Id.ToString()[..8]}.json";
 * O corte é em unidades UTF-16 (igual a `String.prototype.slice` no JS) e a substituição é
 * por unidade UTF-16 (regex sem flag `u`), reproduzindo o comportamento do .NET.
 * A pasta de mídia tem o mesmo nome sem `.json`.
 */
export function installedCareerBaseName(name: string, id: string): string {
  let fileName = name.length > 20 ? name.slice(0, 20) : name;
  fileName = fileName.replace(/[^a-zA-Z0-9]/g, '_');
  return `${fileName}.${id.toLowerCase().slice(0, 8)}`;
}

export function installedCareerFileName(name: string, id: string): string {
  return `${installedCareerBaseName(name, id)}.json`;
}
