export const InspectorSection: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => {
  return <div className="px-3 py-2.5">{children}</div>;
};

export const InspectorDivider: React.FC = () => {
  return <div className="h-[1px] bg-black/[0.06]"></div>;
};
