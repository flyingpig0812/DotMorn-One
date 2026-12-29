import { tr, uiMessage } from '../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, TableProperties } from 'lucide-react';
import type { IndexState, NoteProperty } from '../../../shared/contracts.ts';
import {
  defaultPropertyView,
  propertyViewRows,
  type PropertyViewAction,
  type PropertyViewSettings,
  type PropertyViewState,
} from '../../../shared/property-views.ts';
import { PropertyViewControls } from './PropertyViewControls.tsx';
import {
  PropertyCell,
  propertyErrorMessage,
  usePropertyCellEditor,
  type SaveNoteProperty,
} from './PropertyCellEditor.tsx';

export function PropertiesView({
  root,
  index,
  busy,
  open,
  save,
}: {
  root: string;
  index: IndexState | null;
  busy: boolean;
  open: (path: string) => void;
  save: SaveNoteProperty;
}) {
  const [records, setRecords] = useState<NoteProperty[] | null>(null);
  const [savedViews, setSavedViews] = useState<PropertyViewState | null>(null);
  const [viewSettings, setViewSettings] = useState<PropertyViewSettings>(defaultPropertyView);
  const [loadingViews, setLoadingViews] = useState(true);
  const [changingView, setChangingView] = useState(false);
  const editor = usePropertyCellEditor(root, busy || changingView, save);
  const { edit, locked, notice, setNotice } = editor;
  useEffect(() => {
    let current = true;
    hostPlatform.knowledge
      .getPropertyViews(root)
      .then((state) => {
        if (!current) return;
        setSavedViews(state);
        setViewSettings(state.views.find(({ id }) => id === state.activeId)?.settings ?? defaultPropertyView);
      })
      .catch((error) => {
        if (current) setNotice(propertyErrorMessage(error));
      })
      .finally(() => {
        if (current) setLoadingViews(false);
      });
    return () => {
      current = false;
    };
  }, [root, setNotice]);

  useEffect(() => {
    if (index?.root !== root || index.indexing) return;
    let active = true;
    hostPlatform.knowledge
      .noteProperties(root)
      .then((items) => {
        if (active) setRecords(items);
      })
      .catch(() => {
        if (active) setRecords([]);
      });
    return () => {
      active = false;
    };
  }, [root, index?.root, index?.indexing, index?.revision]);

  const fields = useMemo(
    () => [...new Set(records?.flatMap((note) => Object.keys(note.properties)) ?? [])].sort(),
    [records],
  );
  const rows = useMemo(
    () => propertyViewRows(records ?? [], viewSettings, edit?.path),
    [records, viewSettings, edit?.path],
  );
  const columns = viewSettings.columns ?? fields;

  async function changeSavedViews(action: PropertyViewAction) {
    if (locked || edit) return false;
    setChangingView(true);
    setNotice('');
    try {
      const state = await hostPlatform.knowledge.changePropertyViews(root, action);
      setSavedViews(state);
      if (action.kind !== 'rename') {
        setViewSettings(state.views.find(({ id }) => id === state.activeId)?.settings ?? defaultPropertyView);
      }
      const messages = {
        select: '',
        create: '新视图已保存。',
        update: '当前视图已更新。',
        rename: '视图已重命名。',
        delete: '视图已删除。',
      };
      setNotice(messages[action.kind]);
      return true;
    } catch (error) {
      setNotice(propertyErrorMessage(error));
      return false;
    } finally {
      setChangingView(false);
    }
  }

  return (
    <section className="properties-view" aria-label={tr('database.properties')}>
      <header className="properties-header">
        <div>
          <TableProperties size={22} />
          <h1>{tr('database.properties')}</h1>
        </div>
        <span>{records ? tr('interfaceText.noteCount', { count: rows.length }) : tr('database.reading')}</span>
      </header>
      <PropertyViewControls
        saved={savedViews}
        settings={viewSettings}
        fields={fields}
        disabled={locked || !!edit || loadingViews}
        change={setViewSettings}
        dispatch={changeSavedViews}
      />
      {notice && (
        <p className="property-edit-notice" role="status">
          {uiMessage(notice)}
        </p>
      )}
      {!records ? (
        <p className="side-empty">{tr('database.readingProperties')}</p>
      ) : (
        <div className="properties-scroll">
          <table>
            <thead>
              <tr>
                <th>{tr('navigation.notes')}</th>
                {columns.map((name) => (
                  <th key={name}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((note) => (
                <tr key={note.path}>
                  <td>
                    <button
                      type="button"
                      className="property-note"
                      disabled={locked || !!edit}
                      title={note.path}
                      onClick={() => open(note.path)}
                    >
                      <span>{note.title}</span>
                      <small>{note.path}</small>
                      <ArrowUpRight size={14} />
                    </button>
                  </td>
                  {columns.map((name) => {
                    const value = Object.hasOwn(note.properties, name) ? note.properties[name] : null;
                    const display = Array.isArray(value) ? value.join(', ') : String(value ?? '');
                    return (
                      <td key={name}>
                        <PropertyCell
                          editor={editor}
                          path={note.path}
                          field={name}
                          label={name}
                          display={display}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p className="side-empty">{tr('database.noMatchingNotes')}</p>}
          {!fields.length && !!rows.length && (
            <p className="side-empty">{tr('database.noYamlPropertiesYetAddFrontMatter')}</p>
          )}
        </div>
      )}
    </section>
  );
}
