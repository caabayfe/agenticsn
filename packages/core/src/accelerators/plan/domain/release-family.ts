// The release family a platform build's name starts with ("glide-brazil-08-05-2026__patch0...").
// Null for a name of another form: the plan then says nothing about the release.
export const releaseFamily = (build: string): string | null =>
  /^glide-([a-z]+)-\d/.exec(build.toLowerCase())?.[1] ?? null;
