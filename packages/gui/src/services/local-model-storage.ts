const MODEL_KEY = 'CSS_MODEL';
const PREVIEW_MODEL_KEY = 'CSS_PREVIEW_MODEL';

type ModelStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const createLocalModelStorage = (storage: ModelStorage) => ({
  readModel: () => storage.getItem(MODEL_KEY),
  readPreview: () => storage.getItem(PREVIEW_MODEL_KEY),
  writeModel: (data: string, preview = false) =>
    storage.setItem(preview ? PREVIEW_MODEL_KEY : MODEL_KEY, data),
  commitPreview: (data: string) => {
    storage.setItem(MODEL_KEY, data);
    storage.removeItem(PREVIEW_MODEL_KEY);
  },
  reset: () => {
    storage.removeItem(MODEL_KEY);
    storage.removeItem(PREVIEW_MODEL_KEY);
  },
});
