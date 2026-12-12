import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { TOOL_BY_ID } from '../data/toolsRegistry';
import { useToast } from './ToastContext';

interface HandoffEntry {
  id: number;
  file: File;
  files: File[];
  targetToolId: string;
}

interface ToolHandoffContextValue {
  handoffFile: (file: File, targetToolId: string) => void;
  handoffFiles: (files: File[], targetToolId: string) => void;
  pendingHandoff: HandoffEntry | null;
  claimHandoff: (id: number) => boolean;
  clearHandoff: (id: number) => void;
}

const ToolHandoffContext = createContext<ToolHandoffContextValue>({
  handoffFile: () => {},
  handoffFiles: () => {},
  pendingHandoff: null,
  claimHandoff: () => false,
  clearHandoff: () => {},
});

export const ToolHandoffProvider: React.FC<{
  onOpenTool: (id: string) => void;
  children: React.ReactNode;
}> = ({ onOpenTool, children }) => {
  const { showToast } = useToast();
  const [pendingHandoff, setPendingHandoff] = useState<HandoffEntry | null>(null);
  const seqRef = useRef(0);
  const consumedIdsRef = useRef<Set<number>>(new Set());

  const handoffFiles = useCallback(
    (files: File[], targetToolId: string) => {
      if (files.length === 0) return;
      const id = ++seqRef.current;
      setPendingHandoff({ id, file: files[0], files, targetToolId });
      onOpenTool(targetToolId);
      const targetName = TOOL_BY_ID.get(targetToolId)?.name ?? targetToolId;
      const label = files.length === 1 ? `"${files[0].name}"` : `${files.length} files`;
      showToast(`Opened ${targetName} with ${label}`);
    },
    [onOpenTool, showToast]
  );

  const handoffFile = useCallback(
    (file: File, targetToolId: string) => {
      handoffFiles([file], targetToolId);
    },
    [handoffFiles]
  );

  const claimHandoff = useCallback((id: number) => {
    if (consumedIdsRef.current.has(id)) return false;
    consumedIdsRef.current.add(id);
    if (consumedIdsRef.current.size > 50) {
      const oldest = consumedIdsRef.current.values().next().value;
      if (oldest !== undefined) consumedIdsRef.current.delete(oldest);
    }
    return true;
  }, []);

  const clearHandoff = useCallback((id: number) => {
    setPendingHandoff((curr) => (curr && curr.id === id ? null : curr));
  }, []);

  return (
    <ToolHandoffContext.Provider value={{ handoffFile, handoffFiles, pendingHandoff, claimHandoff, clearHandoff }}>
      {children}
    </ToolHandoffContext.Provider>
  );
};

export const useToolHandoff = () => useContext(ToolHandoffContext);

/**
 * Automatically consumes a handed-off File targeted at `toolId` and passes it to `onReceive`.
 */
export function useReceiveHandoffFile(toolId: string, onReceive: (file: File) => void | Promise<void>) {
  const { pendingHandoff, claimHandoff, clearHandoff } = useToolHandoff();
  const onReceiveRef = useRef(onReceive);
  onReceiveRef.current = onReceive;

  useEffect(() => {
    if (pendingHandoff && pendingHandoff.targetToolId === toolId) {
      const { id, file } = pendingHandoff;
      if (!claimHandoff(id)) return;
      clearHandoff(id);
      void onReceiveRef.current(file);
    }
  }, [pendingHandoff, toolId, claimHandoff, clearHandoff]);
}

/**
 * Automatically consumes a multi-file handoff targeted at `toolId` and passes all files to `onReceive`.
 */
export function useReceiveHandoffFiles(toolId: string, onReceive: (files: File[]) => void | Promise<void>) {
  const { pendingHandoff, claimHandoff, clearHandoff } = useToolHandoff();
  const onReceiveRef = useRef(onReceive);
  onReceiveRef.current = onReceive;

  useEffect(() => {
    if (pendingHandoff && pendingHandoff.targetToolId === toolId) {
      const { id, files } = pendingHandoff;
      if (!claimHandoff(id)) return;
      clearHandoff(id);
      void onReceiveRef.current(files);
    }
  }, [pendingHandoff, toolId, claimHandoff, clearHandoff]);
}
