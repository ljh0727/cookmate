import { Link } from 'react-router-dom'

export function NotFoundPage() {
  return <div className="py-24 text-center"><p className="font-display text-7xl font-black text-primary">404</p><h1 className="mt-4 font-display text-2xl font-bold">这一页还没有上桌</h1><Link to="/" className="btn-primary mt-6">回到菜谱本</Link></div>
}
