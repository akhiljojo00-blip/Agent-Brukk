import { useState } from 'react';
import { ChevronDown, ChevronRight, FileCode2, Folder, FolderOpen } from 'lucide-react';
import type { FileTreeNode } from '../types';

interface FileTreeProps {
  nodes: FileTreeNode[];
  onSelectFile?: (path: string) => void;
}

function TreeBranch({
  node,
  depth,
  onSelectFile,
}: {
  node: FileTreeNode;
  depth: number;
  onSelectFile?: (path: string) => void;
}) {
  const [open, setOpen] = useState(depth === 0);

  if (node.type === 'directory') {
    return (
      <div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          style={{ paddingLeft: `${depth * 12 + 6}px` }}
          className="flex w-full items-center gap-1.5 rounded py-1 pr-2 text-left text-xs text-[#C9D1D9] transition hover:bg-[#1A2028]"
        >
          {open ? (
            <ChevronDown className="h-3 w-3 shrink-0 text-[#8B949E]" />
          ) : (
            <ChevronRight className="h-3 w-3 shrink-0 text-[#8B949E]" />
          )}
          {open ? (
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#E58A3C]" />
          ) : (
            <Folder className="h-3.5 w-3.5 shrink-0 text-[#E58A3C]" />
          )}
          <span className="truncate">{node.name}</span>
        </button>

        {open && node.children && node.children.length > 0 && (
          <div>
            {node.children.map((child) => (
              <TreeBranch
                key={child.path}
                node={child}
                depth={depth + 1}
                onSelectFile={onSelectFile}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onSelectFile?.(node.path)}
      style={{ paddingLeft: `${depth * 12 + 22}px` }}
      className="flex w-full items-center gap-1.5 rounded py-1 pr-2 text-left text-xs text-[#8B949E] transition hover:bg-[#1A2028] hover:text-[#E6EDF3]"
      title={node.path}
    >
      <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[#56606D]" />
      <span className="truncate font-mono text-[11px]">{node.name}</span>
    </button>
  );
}

export function FileTree({ nodes, onSelectFile }: FileTreeProps) {
  if (nodes.length === 0) {
    return (
      <p className="px-2 py-3 text-xs text-[#56606D]">
        No visible files (or all filtered by .agentignore).
      </p>
    );
  }

  return (
    <div className="space-y-0.5">
      {nodes.map((node) => (
        <TreeBranch key={node.path} node={node} depth={0} onSelectFile={onSelectFile} />
      ))}
    </div>
  );
}
