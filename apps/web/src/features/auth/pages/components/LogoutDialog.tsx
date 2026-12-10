import {Dialog} from '../../../../components/ui/Dialog';
import {Button} from '../../../../components/ui/Button';

export default function LogoutDialog({hasChanges,onCancel,onConfirm}:{hasChanges:boolean;onCancel:()=>void;onConfirm:()=>void}){
 return <Dialog title="Bạn muốn đăng xuất?" onClose={onCancel}>
  <p>{hasChanges?'Bạn có thay đổi chưa lưu. Đăng xuất sẽ bỏ những thay đổi này; bản nháp đã lưu vẫn được giữ nguyên.':'Bạn sẽ cần đăng nhập lại để tiếp tục sử dụng hệ thống.'}</p>
  <div className="hr-dialog__actions hr-action-group"><Button variant="secondary" onClick={onCancel}>Ở lại</Button><Button variant={hasChanges?'danger':'primary'} onClick={onConfirm}>{hasChanges?'Bỏ thay đổi và đăng xuất':'Đăng xuất'}</Button></div>
 </Dialog>;
}
