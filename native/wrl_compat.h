// wrl_compat.h — MinGW-w64 下的最小 WRL 兼容实现
//
// 微软 WRL 的 Callback / Make / RuntimeClass 在 MSVC 的 <wrl.h> 里实现完整，
// 但 MinGW-w64 自带的 <wrl.h> 只有 ComPtr，缺少 Callback 和 RuntimeClass。
// WebView2 的回调接口都是单继承 IUnknown + Invoke(...)，所以这里用一个小模板
// 提供等价行为，避免把 WebView2EnvironmentOptions.h 里那套 WRL 类搬过来。
//
// 仅当定义了 RB_USE_WEBVIEW2_LOADER_DLL（Linux 交叉编译）时包含在 main.cpp 中；
// MSVC 构建仍走系统自带的 <wrl.h>。

#ifndef RB_WRL_COMPAT_H
#define RB_WRL_COMPAT_H

#include <windows.h>
#include <cstddef>
#include <functional>
#include <utility>

namespace Microsoft {
namespace WRL {

// 引用计数从 0 开始：赋给 ComPtr 时 AddRef 到 1，临时对象析构时 Release。
// 这样 WebView2 在注册回调时再 AddRef 一次，生命周期刚好闭合，不泄漏。
namespace Details {
inline bool IsIUnknown(REFIID riid) { return IsEqualIID(riid, IID_IUnknown); }
}

template <typename T>
class SimpleComObject : public T {
 protected:
  ULONG refs_ = 0;

 public:
  HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
    if (!ppv) return E_POINTER;
    if (Details::IsIUnknown(riid)) {
      *ppv = static_cast<IUnknown*>(this);
      AddRef();
      return S_OK;
    }
    *ppv = nullptr;
    return E_NOINTERFACE;
  }

  ULONG STDMETHODCALLTYPE AddRef() override { return ++refs_; }

  ULONG STDMETHODCALLTYPE Release() override {
    ULONG left = --refs_;
    if (left == 0) delete this;
    return left;
  }
};

// 从 lambda 的 operator() 签名里拆出参数表，用来生成 Invoke 覆盖。
template <typename F>
struct HandlerTraits;

template <typename R, typename C, typename... Args>
struct HandlerTraits<R (C::*)(Args...) const> {
  // 这里必须显式声明 F：原先直接写 F fn_ 时 F 并无定义，GCC 报错
  // "'F' does not name a type"，随后 Invoke 里也找不到 fn_。
  using F = std::function<R(Args...)>;

  template <typename T>
  class Impl : public SimpleComObject<T> {
    F fn_;
   public:
    template <typename G>
    explicit Impl(G&& fn) : fn_(std::forward<G>(fn)) {}
    HRESULT STDMETHODCALLTYPE Invoke(Args... args) override {
      return static_cast<HRESULT>(fn_(args...));
    }
  };
};

template <typename R, typename C, typename... Args>
struct HandlerTraits<R (C::*)(Args...)> {
  using F = std::function<R(Args...)>;

  template <typename T>
  class Impl : public SimpleComObject<T> {
    F fn_;
   public:
    template <typename G>
    explicit Impl(G&& fn) : fn_(std::forward<G>(fn)) {}
    HRESULT STDMETHODCALLTYPE Invoke(Args... args) override {
      return static_cast<HRESULT>(fn_(args...));
    }
  };
};

// 与 WRL 的 Callback<T>(lambda) 用法一致：返回的对象有 .Get()。
template <typename T>
class Callback {
 public:
  template <typename F>
  explicit Callback(F&& fn) {
    typedef typename HandlerTraits<decltype(&F::operator())>::template Impl<T> ImplT;
    ptr_ = new ImplT(std::forward<F>(fn));
  }
  T* Get() const { return ptr_.Get(); }

 private:
  ComPtr<T> ptr_;
};

// 与 WRL 的 Make<T>() 用法一致，用于自建 COM 对象。
template <typename T, typename... Args>
ComPtr<T> Make(Args&&... args) {
  ComPtr<T> ptr;
  ptr = new SimpleComObject<T>(std::forward<Args>(args)...);
  return ptr;
}

}  // namespace WRL
}  // namespace Microsoft

#endif  // RB_WRL_COMPAT_H
