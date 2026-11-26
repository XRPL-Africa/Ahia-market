import multer from 'multer';

// Memory storage: files are validated (magic bytes) before anything touches disk.
const base = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 8 } });

export const uploadSingle = (field) => base.single(field);
export const uploadArray = (field, max) => base.array(field, max);
export const uploadFields = (fields) => base.fields(fields);
