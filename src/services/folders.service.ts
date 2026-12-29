// See lib/uploader.ts: there are no albums here.
const foldersService = {
  async getFolderById(_id: unknown): Promise<{ photos?: import("@/types/asset").Asset[] }> {
    throw new Error("Folders are not available in Connie.");
  },
};
export default foldersService;
