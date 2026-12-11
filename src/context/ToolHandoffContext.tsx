import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { TOOL_BY_ID } from '../data/toolsRegistry';
import { useToast } from './ToastContext';

interface HandoffEntry {
  id: number;
  file: File;
  targetToolId: string;
}

interface ToolHandoffContextValue {
  handoffFile: (file: File, targetToolId: string) => void;
  pendingHandoff: HandoffEntry | null;
  clearHandoff: (id: number) => void;
}

const ToolHandoffContext = createContext<ToolHandoffContextValue>({
  handoffFile: () => {},
  pendingHandoff: null,
  clearHandoff: () => {},
});

export const ToolHandoffProvider: React.FC<{
  onOpenTool: (id: string) => void;
  children: React.ReactNode;
}> = ({ onOpenTool, children }) => {
  const { showToast } = useToast();
  const [pendingHandoff, setPendingHandoff] = useState<HandoffEntry | null>(null);
  const seqRef = useRef(0);

  const handoffFile = useCallback(
    (file: File, targetToolId: string) => {
      const id = ++seqRef.current;
      setPendingHandoff({ id, file, targetToolId });
      onOpenTool(targetToolId);
      const targetName = TOOL_BY_ID.get(targetToolId)?.name ?? targetToolId;
      showToast(`Sent "${file.name}" to ${targetName}`);
    },
    [onOpenTool, showToast]
  );

  const clearHandoff = useCallback((id: number) => {
    setPendingHandoff((curr) => (curr && curr.id === id ? null : curr));
  }, []);

  return (
    <ToolHandoffContext.Provider value={{ handoffFile, pendingHandoff, clearHandoff }}>
      {children}
    </ToolHandoffContext.Provider>
  );
};

export const useToolHandoff = () => useContext(ToolHandoffContext);

/**
 * Automatically consumes a handed-off File targeted at `toolId` and passes it to `onReceive`.
 */
export function useReceiveHandoffFile(toolId: string, onReceive: (file: File) => void | Promise<void>) {
  const { pendingHandoff, clearHandoff } = useToolHandoff();
  const onReceiveRef = useRef(onReceive);
  onReceiveRef.current = onReceive;

  useEffect(() => {
    if (pendingHandoff && pendingHandoff.targetToolId === toolId) {
      const { id, file } = pendingHandoff;
      clearHandoff(id);
      void onReceiveRef.current(file);
    }
  }, [pendingHandoff, toolId, clearHandoff]);
}
