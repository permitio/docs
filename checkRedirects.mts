import fs from "node:fs/promises";
import path from "node:path";
import redirects from "./redirects.mts";

const folderPath = "./docs";

// An absolute link to this site in a doc source; doc pages link to each other by path.
const ABSOLUTE_DOCS_LINK = /https:\/\/docs\.permit\.io\//;

const files: string[] = [];

// Recursively search for links in files
async function searchLinksInFolder(dir: string, links: readonly string[]): Promise<void> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const entryPath = path.join(dir, entry.name);
    await (entry.isDirectory()
      ? searchLinksInFolder(entryPath, links)
      : searchLinksInFile(entryPath, links));
  }
}

// Check if the file contains any of the links
async function searchLinksInFile(filePath: string, links: readonly string[]): Promise<void> {
  const content = await fs.readFile(filePath, "utf8");
  links.forEach((link) => {
    if (content.includes(`(${link})`)) {
      files.push(`Found link "${link}" in file: ${filePath}`);
    }
  });
  if (ABSOLUTE_DOCS_LINK.test(content)) {
    files.push(`Found link "https://docs.permit.io/" in file: ${filePath}`);
  }
}

try {
  const links = redirects.flatMap(({ from }) => from);
  await searchLinksInFolder(folderPath, links);
  if (files.length > 0) {
    console.log("The following files contain links to pages that have been redirected:");
    console.log("--------------------------------------------------------------");
    console.log(files.join("\n"));
    console.log("--------------------------------------------------------------");
    console.log("Please update the links in the files above to the new URLs.");
    process.exit(2);
  }
  console.log("No redirect issues found!");
} catch (error) {
  console.error("An error occurred:", error);
  process.exit(1);
}
