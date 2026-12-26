/** How many lines a file, or all in a folder, adds and takes away; a 0 isn't shown. */
export const FileCounts = ({ adds, dels }: { adds: number; dels: number }) => (
  <span className="kd-file-counts">
    {adds > 0 && <span data-kind="add">+{adds}</span>}
    {dels > 0 && <span data-kind="del">−{dels}</span>}
  </span>
);
