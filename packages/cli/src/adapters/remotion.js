import fs from "node:fs";
import path from "node:path";

// Remotion: React compositions. Scene boundaries live in JSX, so comments map to a
// frame number; agents find the <Sequence> that covers it.
export default {
  id: "remotion",
  label: "Remotion",
  detect(root) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      if (deps.remotion || deps["@remotion/cli"]) return 90;
    } catch {
      /* not Remotion */
    }
    return 0;
  },
  ignore: ["out/", "build/", ".remotion/"],
  renderDirs: ["out"],
  renderHint: "npx remotion render <composition-id> out/video.mp4",
  timeline() {
    return [];
  },
  locate(_timeline, t, fps) {
    return fps ? { frame: Math.round(t * fps), scene: null, file: null } : null;
  },
};
