/** Whether a file name is a YAML file's, by its extension (.yaml or .yml, in any case). */
export function isYamlName(name: string): boolean {
  return /\.ya?ml$/i.test(name);
}

/** Whether a file name is a ZIP archive's, by its extension (in any case). */
export function isZipName(name: string): boolean {
  return /\.zip$/i.test(name);
}
