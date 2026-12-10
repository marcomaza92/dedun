import Button from "./Button";
import form from "./Form.module.css";
import Sheet from "./Sheet";
import { Download, Trash, Upload } from "./icons";

type Props = {
  hasItems: boolean;
  onRename: () => void;
  onImport: () => void;
  onExport: () => void;
  onDelete: () => void;
  onClose: () => void;
};

export default function ListMenu({ hasItems, onRename, onImport, onExport, onDelete, onClose }: Props) {
  return (
    <Sheet title="Opciones de la lista" onClose={onClose}>
      <div className={form.actions}>
        <Button variant="secondary" onClick={onRename}>
          Cambiar nombre
        </Button>
        <Button variant="link" onClick={onImport}>
          <Upload size={20} /> Importar CSV
        </Button>
        <Button variant="link" onClick={onExport} disabled={!hasItems}>
          <Download size={20} /> Exportar CSV
        </Button>
        <Button variant="danger" onClick={onDelete}>
          <Trash size={20} /> Borrar lista
        </Button>
      </div>
    </Sheet>
  );
}
