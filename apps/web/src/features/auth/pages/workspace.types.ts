import type { IUser } from '@my-project/shared';

export type WorkspaceProps = {
  account: IUser;
  logout: () => void;
};
