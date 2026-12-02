import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { SnapKind } from '../../../shared/recording';
import { ContextMenu } from './ContextMenu';

function renderMenu(kind: SnapKind, onMakeGif = vi.fn()) {
  render(
    <ContextMenu
      x={0}
      y={0}
      activeTool="pointer"
      activeColor="#ef4444"
      activeStrokeWidth={2}
      hasShadow
      hasAnnotations={false}
      kind={kind}
      onSetTool={vi.fn()}
      onSetColor={vi.fn()}
      onSetStroke={vi.fn()}
      onCopy={vi.fn()}
      onToggleShadow={vi.fn()}
      onClose={vi.fn()}
      onDelete={vi.fn()}
      onDuplicate={vi.fn()}
      onRevert={vi.fn()}
      onMakeGif={onMakeGif}
      onDismiss={vi.fn()}
    />,
  );
  return onMakeGif;
}

describe('ContextMenu', () => {
  it('has annotation tools for a screenshot', () => {
    renderMenu('image');
    expect(screen.getByTitle('Arrow')).toBeInTheDocument();
    expect(screen.getByText('Copy Image')).toBeInTheDocument();
    expect(screen.getByText('Revert to Original')).toBeInTheDocument();
    expect(screen.queryByText('Make GIF')).not.toBeInTheDocument();
  });

  it('drops the tools for a video and offers Make GIF', async () => {
    const user = userEvent.setup();
    const onMakeGif = renderMenu('video');
    expect(screen.queryByTitle('Arrow')).not.toBeInTheDocument();
    expect(screen.queryByText('Revert to Original')).not.toBeInTheDocument();
    expect(screen.getByText('Copy File')).toBeInTheDocument();

    await user.click(screen.getByText('Make GIF'));
    expect(onMakeGif).toHaveBeenCalled();
  });

  it('does not offer Make GIF on a GIF', () => {
    renderMenu('gif');
    expect(screen.queryByText('Make GIF')).not.toBeInTheDocument();
  });
});
