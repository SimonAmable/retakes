// Any folder: footage edits, ffmpeg scripts, After Effects exports, other engines.
// Versions, compare and frame comments all work; there's just no scene map.
export default {
  id: "generic",
  label: "Any folder",
  detect() {
    return 1;
  },
  ignore: ["renders/", "exports/", "out/"],
  renderDirs: ["renders", "exports", "out", "output"],
  renderHint: null,
  timeline() {
    return [];
  },
  locate() {
    return null;
  },
};
